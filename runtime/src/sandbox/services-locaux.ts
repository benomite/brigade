// Les services locaux qu'un projet déclare : ce que ses tests joignent sur la
// boucle locale du Mac (un Postgres sur localhost:5432). Le bac à sable d'un
// cook ne joint que la liste réseau du projet ; un service local s'y ajoute,
// un hôte et un port à la fois — jamais la boucle locale entière. La station
// ne démarre ni n'installe rien : le service tourne déjà.
//
// Le dépôt les déclare dans `.claude/brigade/services-locaux`, un par ligne,
// `hôte:port` (`localhost` ou `127.0.0.1`) ; `#` ouvre un commentaire. Relu à
// chaque lancement, sur la branche d'intégration, comme la liste réseau.
export type ServiceLocal = { hote: "localhost" | "127.0.0.1"; port: number };

// Les entrées que ces services ajoutent à `allowedDomains` du bac à sable :
// exactement leur hôte et leur port.
export const entreesReseau = (services: ServiceLocal[]): string[] => services.map((service) => `${service.hote}:${service.port}`);
