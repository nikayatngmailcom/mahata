/** Remove only diagnostic/test accounts and their orders; keep the real user data. */
import fs from "node:fs";

const DATA = "D:/mahata/backup-server/data";
const read = (f) => JSON.parse(fs.readFileSync(`${DATA}/${f}`, "utf8"));
const write = (f, o) => fs.writeFileSync(`${DATA}/${f}`, JSON.stringify(o, null, 2));

const users = read("users.json");
const testUsers = users.users.filter((u) => /@example\.invalid$/i.test(u.email) || /^diag-|^edge-|^qa-/i.test(u.email));
const ids = new Set(testUsers.map((u) => u.id));
users.users = users.users.filter((u) => !ids.has(u.id));
write("users.json", users);

const orders = read("orders.json");
const before = orders.orders.length;
orders.orders = orders.orders.filter((o) => !ids.has(o.userId));
write("orders.json", orders);

const sessions = read("sessions.json");
let dropped = 0;
for (const [sid, s] of Object.entries(sessions.sessions || {})) {
  if (ids.has(s.userId)) {
    delete sessions.sessions[sid];
    dropped++;
  }
}
write("sessions.json", sessions);

console.log(`removed users: ${testUsers.map((u) => u.email).join(", ") || "none"}`);
console.log(`removed orders: ${before - orders.orders.length}; sessions: ${dropped}`);
console.log(`remaining users: ${users.users.length}, orders: ${orders.orders.length}`);
