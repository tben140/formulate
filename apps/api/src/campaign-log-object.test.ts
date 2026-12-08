import { describe, expect, it } from "vitest";

import { CampaignLog } from "./campaign-log";
import { handleCampaignLog } from "./routes/campaign-log";

/**
 * The change log's Durable Object, against an in-memory stand-in for its SQL
 * storage that understands exactly the statements it runs. The webhook and
 * the reading route are tested through campaignLogRoute (campaign-log.test.ts).
 */

type Row = Record<string, unknown>;

const fakeSql = () => {
  const state = new Map<string, string>();
  let log: { id: number; at: string; topic: string; handle: string; changes: string }[] =
    [];
  let nextId = 1;
  const rows = (list: Row[]) => ({ toArray: () => list });
  const exec = (query: string, ...args: unknown[]) => {
    const q = query.replace(/\s+/g, " ").trim();
    if (q.startsWith("CREATE TABLE")) return rows([]);
    if (q.startsWith("SELECT fields FROM state")) {
      const fields = state.get(String(args[0]));
      return rows(fields === undefined ? [] : [{ fields }]);
    }
    if (q.startsWith("DELETE FROM state")) {
      state.delete(String(args[0]));
      return rows([]);
    }
    if (q.startsWith("INSERT INTO state")) {
      state.set(String(args[0]), String(args[1]));
      return rows([]);
    }
    if (q.startsWith("INSERT INTO log")) {
      const [at, topic, handle, changes] = args.map(String);
      log.push({
        id: nextId++,
        at: at!,
        topic: topic!,
        handle: handle!,
        changes: changes!,
      });
      return rows([]);
    }
    if (q.startsWith("DELETE FROM log")) {
      const max = Math.max(...log.map((entry) => entry.id));
      log = log.filter((entry) => entry.id > max - Number(args[0]));
      return rows([]);
    }
    if (q.startsWith("SELECT at, topic, handle, changes FROM log")) {
      const byHandle = q.includes("WHERE handle = ?");
      const limit = Number(byHandle ? args[1] : args[0]);
      return rows(
        [...log]
          .reverse()
          .filter((entry) => !byHandle || entry.handle === args[0])
          .slice(0, limit)
          .map(({ at, topic, handle, changes }) => ({ at, topic, handle, changes })),
      );
    }
    throw new Error(`unexpected SQL: ${q}`);
  };
  return { exec, size: () => log.length };
};

const object = () => {
  const sql = fakeSql();
  const ctx = { storage: { sql } } as unknown as ConstructorParameters<
    typeof CampaignLog
  >[0];
  return { log: new CampaignLog(ctx, {}), sql };
};

describe("CampaignLog", () => {
  it("records a new campaign's fields, then only what an edit changes", () => {
    const { log } = object();
    expect(
      log.record(
        "metaobjects/create",
        "bf",
        { badge: "Black Friday", ends: "1 Dec" },
        "t1",
      ),
    ).toMatchObject({ handle: "bf", topic: "metaobjects/create" });
    const edit = log.record(
      "metaobjects/update",
      "bf",
      { badge: "Black Friday", ends: "2 Dec" },
      "t2",
    );
    expect(edit?.changes).toEqual([expect.objectContaining({ field: "ends", before: "1 Dec", after: "2 Dec" })]);
  });

  it("ignores an edit that changes nothing: a retry, or a save with no change", () => {
    const { log } = object();
    log.record("metaobjects/create", "bf", { badge: "Black Friday" }, "t1");
    expect(
      log.record("metaobjects/update", "bf", { badge: "Black Friday" }, "t2"),
    ).toBeNull();
  });

  it("logs a deletion, and a campaign made again starts from nothing", () => {
    const { log } = object();
    log.record("metaobjects/create", "bf", { badge: "Black Friday" }, "t1");
    expect(log.record("metaobjects/delete", "bf", {}, "t2")?.topic).toBe(
      "metaobjects/delete",
    );
    expect(
      log.record("metaobjects/create", "bf", { badge: "Black Friday" }, "t3")?.changes,
    ).toEqual([expect.objectContaining({ field: "badge", before: null })]);
  });

  it("reads the newest first, for one campaign or all, up to the limit", () => {
    const { log } = object();
    log.record("metaobjects/create", "bf", { badge: "A" }, "t1");
    log.record("metaobjects/create", "spring", { badge: "B" }, "t2");
    log.record("metaobjects/update", "bf", { badge: "C" }, "t3");
    expect(log.history(null, 10).map((entry) => entry.at)).toEqual(["t3", "t2", "t1"]);
    expect(log.history("bf", 1).map((entry) => entry.at)).toEqual(["t3"]);
  });

  it("keeps the newest 500 entries", () => {
    const { log, sql } = object();
    for (let i = 0; i < 505; i++)
      log.record("metaobjects/create", `c${i}`, { badge: "x" }, `t${i}`);
    expect(sql.size()).toBe(500);
  });
});

describe("the route", () => {
  it("is a 404 for a path that isn't the log's", async () => {
    const res = await handleCampaignLog(
      new Request("https://api.example/campaigns/other"),
      {
        CAMPAIGN_LOG: { idFromName: () => "x", get: () => ({}) },
      } as never,
    );
    expect(res.status).toBe(404);
  });
});
