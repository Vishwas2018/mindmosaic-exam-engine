import type { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { connect } from "./db";
import { asAnon, asAuthenticated, PARENT_C, seed, STUDENT_A, STUDENT_B } from "./fixtures";

let client: Client;
const INSERT = "insert into public.singapore_maths_answers (student_id, question_id, attempt, answer, correct) values ($1, 'sg-y3-parts-c1', 1, 43, true)";
const READ = "select student_id from public.singapore_maths_answers";

describe("Singapore Maths answers", () => {
  beforeEach(async () => {
    client = await connect();
    await client.query("begin");
    await seed(client);
    await client.query(INSERT, [STUDENT_A]);
    await client.query(INSERT, [STUDENT_B]);
  });
  afterEach(async () => {
    await client.query("rollback");
    await client.end();
  });

  it("shows a student only their own answers", async () => {
    await asAuthenticated(client, STUDENT_A);
    expect((await client.query(READ)).rows).toEqual([{ student_id: STUDENT_A }]);
  });

  it("shows a parent only their linked child's answers", async () => {
    await asAuthenticated(client, PARENT_C);
    expect((await client.query(READ)).rows).toEqual([{ student_id: STUDENT_A }]);
  });

  it("shows a signed-out visitor nothing", async () => {
    await asAnon(client);
    await expect(client.query(READ)).rejects.toThrow(/permission denied/);
  });

  it.each(["insert", "update", "delete"])("refuses a student's own %s, so marks cannot be forged", async (action) => {
    await asAuthenticated(client, STUDENT_A);
    const sql = {
      insert: "insert into public.singapore_maths_answers (student_id, question_id, attempt, answer, correct) values (auth.uid(), 'sg-y3-parts-c2', 1, 1, true)",
      update: "update public.singapore_maths_answers set correct = true",
      delete: "delete from public.singapore_maths_answers",
    }[action]!;
    await expect(client.query(sql)).rejects.toThrow(/permission denied/);
  });

  it("keeps the first record of an attempt", async () => {
    await expect(client.query(INSERT, [STUDENT_A])).rejects.toThrow(/duplicate key/);
  });
});
