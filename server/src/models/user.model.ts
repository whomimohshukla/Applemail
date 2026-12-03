import type { OAuthProvider } from "../config/oauth.js";
import { prisma } from "../config/database.js";

type OAuthProfile = {
  provider: OAuthProvider;
  providerAccountId: string;
  email: string;
  name: string;
};

export const userModel = {
  findById(id: string) {
    return prisma.user.findUnique({
      where: { id },
      include: { identities: { select: { provider: true } } }
    });
  },

  findByEmail(email: string) {
    return prisma.user.findUnique({
      where: { email },
      include: { identities: { select: { provider: true } } }
    });
  },

  updateName(id: string, name: string) {
    return prisma.user.update({ where: { id }, data: { name } });
  },

  delete(id: string) {
    return prisma.user.delete({ where: { id } });
  },

  async findOrCreateFromOAuth(profile: OAuthProfile) {
    return prisma.$transaction(async (transaction) => {
      const identity = await transaction.oAuthIdentity.findUnique({
        where: {
          provider_providerAccountId: {
            provider: profile.provider,
            providerAccountId: profile.providerAccountId
          }
        },
        include: { user: true }
      });

      if (identity) {
        return identity.user;
      }

      const existingUser = await transaction.user.findUnique({
        where: { email: profile.email }
      });

      if (existingUser) {
        await transaction.oAuthIdentity.create({
          data: {
            provider: profile.provider,
            providerAccountId: profile.providerAccountId,
            userId: existingUser.id
          }
        });
        return existingUser;
      }

      return transaction.user.create({
        data: {
          email: profile.email,
          name: profile.name,
          identities: {
            create: {
              provider: profile.provider,
              providerAccountId: profile.providerAccountId
            }
          }
        }
      });
    });
  },

  async findOrCreateFromVerifiedEmail(email: string, name: string) {
    return prisma.$transaction(async (transaction) => {
      const user = await transaction.user.upsert({
        where: { email },
        create: { email, name },
        update: {}
      });

      await transaction.oAuthIdentity.upsert({
        where: {
          provider_providerAccountId: {
            provider: "email",
            providerAccountId: email
          }
        },
        create: {
          provider: "email",
          providerAccountId: email,
          userId: user.id
        },
        update: {}
      });

      return user;
    });
  }
};
