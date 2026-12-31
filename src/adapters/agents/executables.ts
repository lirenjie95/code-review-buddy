import { access, constants } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, resolve } from "node:path";

/** Node cannot start the `.cmd` files of npm without a shell, which would interpret the prompt. */
const EXTENSION = process.platform === "win32" ? ".exe" : "";

/**
 * Every executable of that name, starting with the one that a shell would run. A path stands for
 * itself. The results are absolute, because an agent runs inside the reviewed code, which must not
 * provide the executable.
 */
export async function findExecutables(name: string): Promise<string[]> {
  if (/[\\/]/.test(name)) return [fromHome(name)];
  const path = (process.env.PATH ?? "").split(delimiter).filter(isAbsolute);
  // Installers of agents use this directory even if it is not in the `PATH`.
  const directories = new Set([...path, join(homedir(), ".local", "bin")]);
  const file = name.endsWith(EXTENSION) ? name : name + EXTENSION;
  const files = [...directories].map((directory) => join(directory, file));
  const found = await Promise.all(files.map(isExecutable));
  return files.filter((_, i) => found[i]);
}

/** Makes a path that the user entered absolute, so that it never points into the reviewed code. */
export function fromHome(path: string): string {
  return resolve(homedir(), path.replace(/^~(?=[\\/])/, "."));
}

async function isExecutable(file: string): Promise<boolean> {
  try {
    await access(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
