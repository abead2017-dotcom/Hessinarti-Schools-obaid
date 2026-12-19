import { Router, type IRouter, type Request, type Response } from "express";
import { db, users } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { adminAuth } from "../lib/firebase-admin.js";
import { createSessionToken } from "../auth.js";
import { getSessionCookieOptions } from "../cookies.js";
import { COOKIE_NAME, ONE_YEAR_MS } from "../shared/const.js";

const router: IRouter = Router();

async function upsertFirebaseUser(input: {
  uid: string;
  email: string | null;
  name: string | null;
}) {
  try {
    const anyUser = await db.select({ id: users.id }).from(users).limit(1);
    const defaultRole = anyUser.length === 0 ? "admin" : "user";

    const [existingByUid] = await db
      .select()
      .from(users)
      .where(eq(users.firebaseUid, input.uid))
      .limit(1);

    if (existingByUid) {
      const [updated] = await db
        .update(users)
        .set({
          email: input.email ?? existingByUid.email,
          name: input.name ?? existingByUid.name,
          lastSignedIn: new Date(),
        })
        .where(eq(users.id, existingByUid.id))
        .returning();
      return updated ?? existingByUid;
    }

    if (input.email) {
      const [existingByEmail] = await db
        .select()
        .from(users)
        .where(sql`lower(${users.email}) = ${input.email.toLowerCase()}`)
        .limit(1);
      if (existingByEmail) {
        const [linked] = await db
          .update(users)
          .set({
            firebaseUid: input.uid,
            name: existingByEmail.name ?? input.name,
            lastSignedIn: new Date(),
          })
          .where(eq(users.id, existingByEmail.id))
          .returning();
        return linked ?? existingByEmail;
      }
    }

    const [upserted] = await db
      .insert(users)
      .values({
        openId: `firebase-${input.uid}`,
        firebaseUid: input.uid,
        name: input.name ?? input.email?.split("@")[0] ?? "مستخدم Google",
        email: input.email,
        loginMethod: "google",
        role: defaultRole,
        lastSignedIn: new Date(),
      })
      .onConflictDoUpdate({
        target: users.firebaseUid,
        set: {
          email: input.email ?? undefined,
          name: input.name ?? undefined,
          lastSignedIn: new Date(),
        },
      })
      .returning();

    return upserted;
  } catch (error) {
    console.error("Database Firebase user upsert failed:", error);
    throw new Error("تعذّر حفظ بيانات المستخدم، يرجى المحاولة لاحقاً", { cause: error });
  }
}

router.post("/auth/firebase", async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "رمز المصادقة مفقود" });
    return;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ error: "رمز المصادقة فارغ" });
    return;
  }

  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error("Error verifying Firebase ID token:", error);
    res.status(401).json({ error: "رمز المصادقة غير صالح أو منتهي الصلاحية" });
    return;
  }

  try {
    const user = await upsertFirebaseUser({
      uid: decoded.uid,
      email: decoded.email ?? null,
      name: typeof decoded.name === "string" ? decoded.name : null,
    });

    const sessionToken = await createSessionToken(user.id, ONE_YEAR_MS);
    const cookieOptions = getSessionCookieOptions(req);
    res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });

    const { password: _, ...safeUser } = user;
    res.json({ user: safeUser });
  } catch (error: unknown) {
    console.error("Failed to complete Firebase login:", error);
    const message = error instanceof Error ? error.message : "تعذّر إتمام تسجيل الدخول";
    res.status(500).json({ error: message });
  }
});

export default router;
