/** File-backed project store: one JSON file per project, written atomically. */
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { Project } from "../domain/types.js";

export const ID_RE = /^[a-z0-9-]{6,48}$/;

export class Store {
  constructor(private dir: string) { mkdirSync(dir, { recursive: true }); }

  newId(name: string): string {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "project";
    return `${slug}-${randomBytes(3).toString("hex")}`;
  }
  private path(id: string) {
    if (!ID_RE.test(id)) throw new Error("invalid project id");
    return join(this.dir, `${id}.json`);
  }
  get(id: string): Project | undefined {
    if (!ID_RE.test(id) || !existsSync(this.path(id))) return undefined;
    return JSON.parse(readFileSync(this.path(id), "utf8")) as Project;
  }
  save(p: Project): void {
    const target = this.path(p.id);
    const tmp = `${target}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(p, null, 2));
    renameSync(tmp, target);
  }
  list(): { id: string; name: string; stage: string; locked: boolean; createdAt: string }[] {
    return readdirSync(this.dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(this.dir, f), "utf8")) as Project)
      .map((p) => ({ id: p.id, name: p.name, stage: p.stage, locked: p.locked, createdAt: p.createdAt }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}
