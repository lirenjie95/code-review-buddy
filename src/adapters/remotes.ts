import type { GitRepo } from "./git";

/**
 * What to fetch a repository from. Prefers a configured remote, which carries the user's choice of
 * protocol and credentials.
 */
export async function remoteFor(repo: GitRepo, repository: string): Promise<string> {
  const { hostname, pathname } = new URL(repository.toLowerCase());
  const candidates = (await repo.remotes())
    .map(({ name, url }) => ({ name, location: locationOf(url) }))
    .filter(({ location }) => location.endsWith(pathname));
  // The host may be an alias from the user's SSH configuration, so it only ranks the matches.
  const exact = candidates.find(({ location }) => location === `${hostname}${pathname}`);
  const match = exact ?? candidates[0];
  return match?.name ?? repository;
}

/** Reduces the forms Git accepts, such as `git@host:owner/repo.git`, to `host/owner/repo`. */
export function locationOf(remote: string): string {
  const address = remote.toLowerCase().replace(/(\.git)?\/?$/, "");
  if (address.includes("://") && URL.canParse(address)) {
    const { hostname, pathname } = new URL(address);
    return `${hostname}${pathname}`;
  }
  return address.replace(/^[^/@]*@/, "").replace(":", "/");
}
