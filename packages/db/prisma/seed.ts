import {
  connectorDefinitions as integrations,
  triggerConnectorDefinitions,
} from "@repo/connectors/catalog";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function seedDB() {
  try {
    const discovery = (definition: (typeof integrations)[number]) => ({
      id: definition.key,
      name: definition.name,
      image: definition.image,
    });
    await prisma.availableTrigger.createMany({
      data: triggerConnectorDefinitions.map(discovery),
      skipDuplicates: true,
    });
    await prisma.availableAction.createMany({
      data: integrations.filter((item) => !item.triggerOnly).map(discovery),
      skipDuplicates: true,
    });
    for (const definition of integrations.filter((item) => !item.triggerOnly)) {
      const { key, version, name, description, image, authType } = definition;
      await prisma.availableAction.update({
        where: { id: key },
        data: { name, image },
      });
      await prisma.connectorDefinition.upsert({
        where: { key_version: { key, version } },
        create: {
          id: `${key}-v${version}`,
          key,
          version,
          name,
          description,
          image,
          authType,
          actionSchema: {},
        },
        update: { name, description, image, authType, active: true },
      });
    }
    const users = await prisma.user.findMany({
      select: { id: true, name: true },
    });
    for (const user of users) {
      const existingMembership = await prisma.organizationMember.findFirst({
        where: { userId: user.id },
      });
      if (existingMembership) continue;
      const slug = `${user.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")}-${user.id}`;
      const organization = await prisma.organization.create({
        data: { name: `${user.name}'s workspace`, slug, ownerId: user.id },
      });
      await prisma.organizationMember.create({
        data: {
          organizationId: organization.id,
          userId: user.id,
          role: "OWNER",
        },
      });
    }
  } catch (error) {
    console.error("Error seeding content:", error);
    throw error;
  }
}

seedDB().finally(() => prisma.$disconnect());
