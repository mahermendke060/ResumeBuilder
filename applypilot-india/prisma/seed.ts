import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

// Idempotent local-dev seed. Creates a demo account so you can poke around
// without going through signup. Safe to re-run.

const prisma = new PrismaClient();

async function main() {
  const email = process.env.SEED_EMAIL ?? "demo@applypilot.local";
  const password = process.env.SEED_PASSWORD ?? "demo1234";

  const passwordHash = await bcrypt.hash(password, 12);

  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      name: "Demo User",
      passwordHash,
    },
  });

  await prisma.userProfile.upsert({
    where: { userId: user.id },
    update: {},
    create: {
      userId: user.id,
      location: "Bengaluru, India",
      currentTitle: "Software Engineer",
      yearsExperience: 4,
      preferredCities: ["Bengaluru", "Pune", "Remote"],
      preferredRoles: ["Backend Engineer", "Platform Engineer"],
    },
  });

  console.log("✓ Seeded demo account");
  console.log(`   email:    ${email}`);
  console.log(`   password: ${password}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
