import type { FailureOfTerminal, FrameFromStation, FrameToStation, TargetOfTerminal } from "../../src/vue/bridge.d.ts";

type Answer = { connexion: number } | { echec: FailureOfTerminal };

export function fakeTerminalBridge(answerOf: (target: TargetOfTerminal) => Answer | Promise<Answer>) {
  let onFrame: ((connection: number, frame: FrameFromStation) => void) | undefined;
  let onEnd: ((connection: number, failure?: FailureOfTerminal) => void) | undefined;
  const joined: TargetOfTerminal[] = [];
  const sent: { connection: number; frame: FrameToStation }[] = [];
  const closed: number[] = [];
  const bridge = {
    joindreLeTerminal: (target: TargetOfTerminal) => (joined.push(target), Promise.resolve(answerOf(target))),
    envoyerAuTerminal: (connection: number, frame: FrameToStation) => void sent.push({ connection, frame }),
    fermerLeTerminal: (connection: number) => void closed.push(connection),
    surTrameDuTerminal: (receive: typeof onFrame) => void (onFrame = receive),
    surFinDuTerminal: (receive: typeof onEnd) => void (onEnd = receive),
  };
  return {
    bridge,
    joined,
    sent,
    closed,
    station: (connection: number, frame: FrameFromStation) => onFrame?.(connection, frame),
    stationEnds: (connection: number, failure?: FailureOfTerminal) => onEnd?.(connection, failure),
  };
}
