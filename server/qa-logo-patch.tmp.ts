import { writeFileSync } from "node:fs";
import { prisma } from "./src/config/database.js";
async function main() {
  const id = "cmxc2c2sl0013cik8m2iriccm";
  const lead = await prisma.companyLead.findUnique({ where: { id }, select: { id: true, name: true, website: true } });
  if (!lead) throw new Error("lead not found");
  writeFileSync("/tmp/opencode/lead-restore.json", JSON.stringify({ id, website: lead.website }));
  await prisma.companyLead.update({ where: { id }, data: { website: "https://www.linkedin.com/company/example" } });
  console.log(JSON.stringify({ id, name: lead.name }));
}
void main().finally(() => prisma.$disconnect());
