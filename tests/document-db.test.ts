import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Collection,
  contains,
  equals,
  FirestoreDocumentDatabase,
  MemoryDocumentDatabase,
  type DocumentDatabase,
} from "@/lib/db/document-db";
import { LocalFileDocumentDatabase } from "@/lib/db/local-file-db";
import { createFakeFirestore } from "./helpers/fake-firestore";

let folder: string;
const databaseFile = () => path.join(folder, "database.json");

beforeEach(async () => {
  folder = await fs.mkdtemp(path.join(os.tmpdir(), "vastally-db-"));
});
afterEach(() => fs.rm(folder, { recursive: true, force: true }));

interface Person {
  name: string;
  tags?: string[];
  visits?: number;
  note?: string;
}

const kinds: Array<[string, () => DocumentDatabase]> = [
  ["memory", () => new MemoryDocumentDatabase()],
  ["a local file", () => new LocalFileDocumentDatabase(databaseFile())],
  [
    "Firestore",
    () => {
      const { db } = createFakeFirestore();
      return new FirestoreDocumentDatabase(() => db);
    },
  ],
];

describe.each(kinds)("Records in %s", (_kind, open) => {
  let people: Collection<Person>;

  beforeEach(async () => {
    people = new Collection<Person>(open(), "people");
    await people.save("a", { name: "Asha", tags: ["new"] });
    await people.save("b", { name: "Bala", tags: ["new", "seen"] });
  });

  it("are found by their id and by what they hold", async () => {
    expect(await people.get("a")).toEqual({ name: "Asha", tags: ["new"] });
    expect(await people.get("nobody")).toBeNull();
    expect(await people.get("")).toBeNull();
    expect(await people.find([equals("name", "Bala")])).toHaveLength(1);
    expect(await people.find([contains("tags", "new")])).toHaveLength(2);
    expect(await people.find([contains("tags", "new"), equals("name", "Asha")])).toHaveLength(1);
    expect(await people.find([contains("tags", "new")], 1)).toHaveLength(1);
  });

  it("are saved without empty fields, and never change behind the back of the database", async () => {
    const person: Person = { name: "Chitra", note: undefined, tags: [] };
    await people.save("c", person);
    person.tags!.push("later");
    expect(await people.get("c")).toStrictEqual({ name: "Chitra", tags: [] });
  });

  it("keep every change when many arrive at once", async () => {
    await Promise.all(
      Array.from({ length: 10 }, () =>
        people.update("a", (current) => ({ ...current!, visits: (current!.visits ?? 0) + 1 }))
      )
    );
    expect((await people.get("a"))?.visits).toBe(10);
  });

  it("stay missing when a change is made to a record that does not exist", async () => {
    expect(await people.update("nobody", (current) => current)).toBeNull();
    expect(await people.get("nobody")).toBeNull();
  });

  it("stay as they were when a step fails halfway", async () => {
    await expect(
      people.transact(async (tx) => {
        tx.set("a", { name: "Changed" });
        tx.delete("b");
        throw new Error("Stop");
      })
    ).rejects.toThrow("Stop");
    expect((await people.get("a"))?.name).toBe("Asha");
    expect(await people.get("b")).not.toBeNull();
  });

  it("are created only once", async () => {
    const create = () => people.transact(async (tx) => tx.create("d", { name: "Divya" }));
    expect(await create()).toEqual({ name: "Divya" });
    await expect(create()).rejects.toThrow();
  });

  it("can be deleted by the hundred", async () => {
    const ids = Array.from({ length: 401 }, (_, index) => `p${index}`);
    await people.transact(async (tx) => ids.forEach((id) => tx.set(id, { name: id })));
    await people.delete(...ids);
    expect(await people.find()).toHaveLength(2);
  });
});

describe("The local database file", () => {
  const kind = { databaseKind: "vastally-isolated-test-db" };

  it("is upgraded from the first format, and the old file is kept", async () => {
    const old = JSON.stringify({
      ...kind,
      schemaVersion: 1,
      profiles: { p1: { name: "Asha" } },
      documentSubmissions: { s1: { name: "No longer used" } },
      config: { displayName: "VMV" },
      vmvControlPlane: { units: { alpha: { slug: "alpha" } } },
      unitPartitions: { alpha: { seekers: { c1: { name: "Bala" } } } },
    });
    await fs.writeFile(databaseFile(), old);
    const database = new LocalFileDocumentDatabase(databaseFile());

    expect(await database.get("profiles", "p1")).toEqual({ name: "Asha" });
    expect(await database.get("app_config", "vastalliance_config")).toEqual({ displayName: "VMV" });
    expect(await database.get("vmv_units", "alpha")).toEqual({ slug: "alpha" });
    expect(await database.get("units/alpha/seekers", "c1")).toEqual({ name: "Bala" });

    await database.transact(async (tx) => tx.set("profiles", "p2", { name: "Chitra" }));
    const saved = JSON.parse(await fs.readFile(databaseFile(), "utf-8"));
    expect(saved.schemaVersion).toBe(2);
    expect(Object.keys(saved.collections.profiles)).toEqual(["p1", "p2"]);
    expect(await fs.readFile(`${databaseFile()}.version-1.json`, "utf-8")).toBe(old);
  });

  it("is left alone when it belongs to something else", async () => {
    await fs.writeFile(databaseFile(), '{"schemaVersion":2,"collections":{}}');
    const database = new LocalFileDocumentDatabase(databaseFile());
    await expect(
      database.transact(async (tx) => tx.set("profiles", "p1", {}))
    ).rejects.toThrow("Refusing to operate");
    expect(await fs.readFile(databaseFile(), "utf-8")).toBe('{"schemaVersion":2,"collections":{}}');
  });
});

describe("Firestore that does not answer", () => {
  it("is reported as a temporary problem, without its technical message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const database = new FirestoreDocumentDatabase(() => {
      throw Object.assign(new Error("14 UNAVAILABLE: secret-host"), { code: 14 });
    });
    await expect(database.get("people", "a")).rejects.toMatchObject({
      status: 503,
      code: "FIRESTORE_UNAVAILABLE",
      message: expect.not.stringContaining("secret-host"),
    });
  });
});
