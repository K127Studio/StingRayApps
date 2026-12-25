/** @type {import("../../types/stingray").App} */
export default {
  run({ event, record, options }) {
    if (event !== "beforeDelete") return;
    const protectedValues = options.values.split("\n").map((v) => v.trim().toLowerCase()).filter(Boolean);
    // SQLite stores yes/no as 1 and 0.
    const raw = record[options.field];
    const value = String(raw ?? "").toLowerCase();
    const asBoolean = raw === 1 ? "true" : raw === 0 ? "false" : value;
    if (protectedValues.includes(value) || protectedValues.includes(asBoolean)) return { type: "reject", message: options.message };
  },
};
