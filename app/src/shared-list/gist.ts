// The shared list gist over a transport the caller injects: the desktop's is `gh` (`transport-gh.ts`), the phone's is another.
// Nothing from the gist is passed to an agent, a prompt, a file, an environment variable or a command argument.
import { FILE_MAIN, MAX_FILES, chooseGist, filesToCopy, kindOf, lookFile, normalise, parseLook, parseMain, parseProject, projectFile, serializeLook, serializeMain, serializeProject, type Look, type Project } from "./format.ts";

export type GistSummary = { id: string; createdAt: string; fileNames: string[] };
export type Reading = { notModified: true } | { notModified?: false; files: Record<string, string>; etag: string | null };

export type Transport = {
  list(): Promise<GistSummary[]>;
  // `null`: the gist is gone. With an ETag, a 304 answers `notModified` and costs nothing.
  read(id: string, etag: string | null): Promise<Reading | null>;
  // A secret gist, never a public one.
  create(files: Record<string, string>): Promise<string>;
  // Only the files named; there is no way to delete one.
  update(id: string, files: Record<string, string>): Promise<void>;
};

export type Settings = {
  transport: Transport;
  now: () => number;
  // True during a quota pause: nothing is read.
  quotaPause: () => boolean;
  // A device that only reads (the phone): `find` chooses the gist by the rule and never merges or marks another one `replaced`.
  readOnly?: boolean;
};

export const READ_EVERY_MS = 60_000;

export type Found = { id: string; replaced: string[]; notice: string | null };
export type Content = { projects: Map<string, Project>; looks: Map<string, Look>; unreadable: string[] };
export type ReadResult = { status: "fresh" | "unchanged" | "throttled" | "paused" | "no-gist"; content: Content | null };

function contentOf(files: Record<string, string>): Content {
  const content: Content = { projects: new Map(), looks: new Map(), unreadable: [] };
  for (const [name, text] of Object.entries(files).slice(0, MAX_FILES)) {
    const known = kindOf(name);
    if (known === null) continue;
    const parsed = known.kind === "project" ? parseProject(text) : parseLook(text);
    if (parsed === null) content.unreadable.push(name);
    else if (known.kind === "project") content.projects.set(known.id, parsed as Project);
    else content.looks.set(known.id, parsed as Look);
  }
  return content;
}

export function sharedList(settings: Settings) {
  const { transport } = settings;
  let id: string | null = null;
  let cache: { etag: string | null; content: Content } | null = null;
  let lastRead = -Infinity;
  // The error of the last real reading, until one succeeds.
  let lastError: unknown = null;

  const mark = (gist: string) => transport.update(gist, { [FILE_MAIN]: serializeMain(true) });

  // The gists that carry `brigade.json` without `replaced`, then the rule for several.
  async function find(): Promise<Found | null> {
    const live: Array<{ id: string; createdAt: string; files: Record<string, string> }> = [];
    for (const gist of await transport.list()) {
      if (!gist.fileNames.includes(FILE_MAIN)) continue;
      const reading = await transport.read(gist.id, null);
      if (reading === null || reading.notModified === true) continue;
      const main = reading.files[FILE_MAIN];
      const parsed = main === undefined ? null : parseMain(main);
      if (parsed !== null && !parsed.replaced) live.push({ id: gist.id, createdAt: gist.createdAt, files: reading.files });
    }
    const chosen = chooseGist(live);
    if (chosen === null) return null;
    const others = live.filter((one) => one.id !== chosen.id);
    if (others.length === 0 || settings.readOnly === true) return { id: chosen.id, replaced: [], notice: null };
    const copied = filesToCopy(chosen.files, others.map((one) => one.files));
    if (Object.keys(copied).length > 0) await transport.update(chosen.id, copied);
    for (const other of others) await mark(other.id);
    const replaced = others.map((one) => one.id);
    return { id: chosen.id, replaced, notice: `Several shared list gists were found: ${chosen.id} is used, ${replaced.join(", ")} marked replaced. Nothing was deleted.` };
  }

  // The gist to write to: found, or created now (only a write needs one), then found again in case another device created one too.
  async function forWriting(): Promise<string> {
    if (id !== null) {
      // A device that knew the gist moves on when another device replaced or merged it.
      const reading = await transport.read(id, null);
      const main = reading === null || reading.notModified === true ? undefined : reading.files[FILE_MAIN];
      const parsed = main === undefined ? null : parseMain(main);
      if (parsed !== null && !parsed.replaced) return id;
      id = null;
      cache = null;
    }
    let found = await find();
    if (found === null) {
      await transport.create({ [FILE_MAIN]: serializeMain(false) });
      found = await find();
      if (found === null) throw new Error("the shared list gist was created but is not in the list of your gists");
    }
    id = found.id;
    return id;
  }

  async function write(files: Record<string, string>): Promise<void> {
    await transport.update(await forWriting(), files);
    cache = null;
  }

  async function readNow(): Promise<ReadResult> {
    lastRead = settings.now();
    if (id === null) {
      const found = await find();
      if (found === null) return { status: "no-gist", content: null };
      id = found.id;
    }
    let reading = await transport.read(id, cache?.etag ?? null);
    if (reading !== null && reading.notModified !== true) {
      const main = reading.files[FILE_MAIN];
      const parsed = main === undefined ? null : parseMain(main);
      if (parsed !== null && parsed.replaced) {
        // Replaced or merged elsewhere: look for the live gist again and read that one.
        id = null;
        cache = null;
        const found = await find();
        if (found === null) return { status: "no-gist", content: null };
        id = found.id;
        reading = await transport.read(id, null);
      }
    }
    if (reading === null) {
      // The gist is gone: the next reading looks for it again.
      id = null;
      cache = null;
      return { status: "no-gist", content: null };
    }
    if (reading.notModified === true && cache !== null) return { status: "unchanged", content: cache.content };
    if (reading.notModified === true) throw new Error("GitHub answered 304 to a reading that sent no ETag");
    cache = { etag: reading.etag, content: contentOf(reading.files) };
    return { status: "fresh", content: cache.content };
  }

  return {
    find,

    async read(): Promise<ReadResult> {
      const status = settings.quotaPause() ? "paused" : settings.now() - lastRead < READ_EVERY_MS ? "throttled" : null;
      if (status !== null) {
        // The last real reading, whichever reader made it: its error is shown to every reader.
        if (lastError !== null) throw lastError;
        return { status, content: cache?.content ?? null };
      }
      try {
        const result = await readNow();
        lastError = null;
        return result;
      } catch (error) {
        lastError = error;
        throw error;
      }
    },

    async writeProject(project: string, value: Project) {
      return write({ [projectFile(project)]: serializeProject(value) });
    },
    // Several projects in one write, as the migration creates the gist.
    async writeProjects(projects: string[]) {
      return write(Object.fromEntries(projects.map((one) => [projectFile(one), serializeProject({ removed: false })])));
    },
    async writeLook(project: string, value: Look) {
      return write({ [lookFile(project)]: serializeLook(value) });
    },
    // The look of a project, only when the gist already exists: a color change never creates it (the migration does), so it cannot skip the migration.
    async writeLookIfGist(project: string, value: Look): Promise<boolean> {
      if (id === null) {
        const found = await find();
        if (found === null) return false;
        id = found.id;
      }
      await write({ [lookFile(project)]: serializeLook(value) });
      return true;
    },

    // Removing writes `removed`; the file is never deleted, and a file that is not there is an error, not a removal.
    async removeProject(project: string): Promise<void> {
      const gist = await forWriting();
      const reading = await transport.read(gist, null);
      if (reading === null || reading.notModified === true) throw new Error("the shared list gist is no longer on GitHub");
      if (!(projectFile(project) in reading.files)) throw new Error(`project ${project} is not in the shared list: there is nothing to remove`);
      await write({ [projectFile(project)]: serializeProject({ removed: true }) });
    },

    // The link leaked: copy every file to a new secret gist, then mark the old one `replaced`, without the new link.
    async replace(): Promise<string> {
      const old = await forWriting();
      const reading = await transport.read(old, null);
      if (reading === null || reading.notModified === true) throw new Error("the shared list gist is no longer on GitHub");
      const files: Record<string, string> = { [FILE_MAIN]: serializeMain(false) };
      for (const [name, text] of Object.entries(reading.files).slice(0, MAX_FILES)) {
        const clean = normalise(name, text);
        if (clean !== null) files[name] = clean;
      }
      const created = await transport.create(files);
      await mark(old);
      id = created;
      cache = null;
      return created;
    },
  };
}
