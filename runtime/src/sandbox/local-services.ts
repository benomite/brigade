export type ServiceLocal = { hote: "localhost" | "127.0.0.1"; port: number };

export const networkEntries = (services: ServiceLocal[]): string[] => services.map((service) => `${service.hote}:${service.port}`);
