import assert from "node:assert/strict";
import { spawn, ChildProcess } from "node:child_process";
import mysql from "mysql2/promise";
import { hashPassword } from "../../src/lib/server/auth";

const TEST_DB = `apv_e2e_${Date.now()}`;
const PORT = 3457;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_EMAIL = "e2e-admin@example.com";
const ADMIN_PASSWORD = "E2ePassword!9876";
const SESSION_SECRET = "e2e-acceptance-secret-0123456789abcdef0123456789abcdef";

import path from "node:path";

function startServer(): ChildProcess {
  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const child = spawn(
    process.execPath,
    [nextBin, "start", "-H", "127.0.0.1", "-p", String(PORT)],
    {
      env: {
        ...process.env,
        NODE_ENV: "production",
        PORT: String(PORT),
        DB_HOST: "127.0.0.1",
        DB_PORT: "3306",
        DB_USER: "root",
        DB_PASSWORD: "",
        DB_NAME: TEST_DB,
        SESSION_SECRET,
        NEXT_PUBLIC_APP_URL: BASE,
        SKIP_SECURE_COOKIE: "true",
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
  return child;
}

async function waitForReady(timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/public/content`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Server did not become ready within timeout");
}

async function stopServer(child: ChildProcess) {
  if (child.killed) return;
  child.kill();
  await new Promise((r) => setTimeout(r, 600));
}

async function main() {
  const conn = await mysql.createConnection({
    host: "127.0.0.1",
    port: 3306,
    user: "root",
    password: "",
  });

  let server: ChildProcess | null = null;
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed++;
    console.log(`  ✓ [PASS] ${name}`);
  };

  try {
    await conn.query(`CREATE DATABASE \`${TEST_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    process.env.DB_HOST = "127.0.0.1";
    process.env.DB_PORT = "3306";
    process.env.DB_USER = "root";
    process.env.DB_PASSWORD = "";
    process.env.DB_NAME = TEST_DB;

    const { initMySQLSchema } = await import("../../src/lib/server/mysql-schema");
    await initMySQLSchema();

    const { hash, salt } = hashPassword(ADMIN_PASSWORD);
    await conn.query(
      `INSERT INTO \`${TEST_DB}\`.\`staff_profiles\` (id, email, full_name, role, password_hash, salt, is_active, status) VALUES (?, ?, ?, ?, ?, ?, 1, 'active')`,
      ["staff-e2e-admin", ADMIN_EMAIL, "E2E Super Admin", "super_admin", hash, salt]
    );

    console.log(`\nStarting live Next.js production server on ${BASE} with DB ${TEST_DB}\n`);
    server = startServer();
    await waitForReady();

    // 1. Unauthorized checks
    await check("Unauthorized users receive 401 on categories & CMS APIs", async () => {
      assert.equal((await fetch(`${BASE}/api/admin/offerings/categories`)).status, 401);
      assert.equal(
        (await fetch(`${BASE}/api/admin/offerings/categories`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "Unauthorized" }),
        })).status,
        401
      );
      assert.equal(
        (await fetch(`${BASE}/api/admin/cms`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ heroHeadline: "Hack" }),
        })).status,
        401
      );
    });

    // 2. Login as admin
    let cookie = "";
    await check("Admin logs in with HttpOnly session cookie", async () => {
      const res = await fetch(`${BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
      });
      assert.equal(res.status, 200, `Login failed: ${await res.clone().text()}`);
      const setCookie = res.headers.get("set-cookie") || "";
      assert.ok(setCookie.includes("apv_staff_session="), "Missing session cookie");
      cookie = setCookie.split(";")[0];
    });

    const authHeaders = () => ({
      "Content-Type": "application/json",
      Cookie: cookie,
    });

    // 3. Uncategorized persistence & protection
    let uncatId = "";
    await check("Uncategorized is persistent and cannot be renamed or deleted", async () => {
      const res = await fetch(`${BASE}/api/admin/offerings/categories`, { headers: authHeaders() });
      assert.equal(res.status, 200);
      const data = await res.json();
      const uncat = data.categories.find((c: any) => c.name.toLowerCase() === "uncategorized");
      assert.ok(uncat, "Uncategorized must exist");
      uncatId = uncat.id;

      const renameRes = await fetch(`${BASE}/api/admin/offerings/categories`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ id: uncatId, name: "Something Else" }),
      });
      assert.equal(renameRes.status, 400);

      const delRes = await fetch(`${BASE}/api/admin/offerings/categories?id=${encodeURIComponent(uncatId)}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      assert.equal(delRes.status, 400);
    });

    // 4. Create categories, reject duplicates, assign service, reject invalid category
    let catAId = "";
    let catBId = "";
    let serviceId = "";
    await check("Create categories, reject duplicates, assign service, reject invalid category", async () => {
      const cA = await (await fetch(`${BASE}/api/admin/offerings/categories`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ name: "Holistic Eye Yoga" }),
      })).json();
      assert.ok(cA.category?.id);
      catAId = cA.category.id;

      const dup = await fetch(`${BASE}/api/admin/offerings/categories`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ name: "holistic eye yoga" }),
      });
      assert.equal(dup.status, 409);

      const cB = await (await fetch(`${BASE}/api/admin/offerings/categories`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ name: "Digital Relief" }),
      })).json();
      catBId = cB.category.id;

      const badOff = await fetch(`${BASE}/api/admin/offerings`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ title: "Orphan Test", category: "NonExistentCategory" }),
      });
      assert.equal(badOff.status, 400);

      const offRes = await fetch(`${BASE}/api/admin/offerings`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          title: "Sunrise Palming Session",
          slug: "sunrise-palming-session",
          category: "Holistic Eye Yoga",
          shortDescription: "Gentle eye relaxation practice",
          durationMinutes: 60,
          format: "individual",
          delivery: "onsite",
          price: { inr: 1800, usd: 25, taxInclusive: true },
          isPublished: true,
        }),
      });
      assert.equal(offRes.status, 200);
      const offJson = await offRes.json();
      serviceId = offJson.offering.id;
    });

    // 5. Rename, reorder, verify empty categories hidden publicly
    await check("Rename & reorder categories, verify public catalogue hides empty categories", async () => {
      const renRes = await fetch(`${BASE}/api/admin/offerings/categories`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ id: catAId, name: "Restorative Eye Yoga" }),
      });
      assert.equal(renRes.status, 200);

      const reordRes = await fetch(`${BASE}/api/admin/offerings/categories`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ orderedIds: [catBId, catAId, uncatId] }),
      });
      assert.equal(reordRes.status, 200);

      const pubJson = await (await fetch(`${BASE}/api/public/content`)).json();
      assert.equal(pubJson.offerings.length, 1);
      assert.equal(pubJson.offerings[0].category, "Restorative Eye Yoga");
      assert.equal(pubJson.categories.length, 1);
      assert.equal(pubJson.categories[0].name, "Restorative Eye Yoga");

      // Empty categories must NOT appear publicly
      assert.ok(!pubJson.categories.some((c: any) => c.name === "Digital Relief"));
      assert.ok(!pubJson.categories.some((c: any) => c.name === "Uncategorized"));
    });

    // 6. Delete category with invalid reassignTo fails, valid reassignTo succeeds transactionally
    await check("Delete category rejects invalid reassignTo and safely reassigns on valid target", async () => {
      const badDel = await fetch(
        `${BASE}/api/admin/offerings/categories?id=${encodeURIComponent(catAId)}&reassignTo=GhostCat`,
        { method: "DELETE", headers: authHeaders() }
      );
      assert.equal(badDel.status, 400);

      const goodDel = await fetch(
        `${BASE}/api/admin/offerings/categories?id=${encodeURIComponent(catAId)}&reassignTo=${encodeURIComponent("Digital Relief")}`,
        { method: "DELETE", headers: authHeaders() }
      );
      assert.equal(goodDel.status, 200);
      const delJson = await goodDel.json();
      assert.equal(delJson.affectedCount, 1);
      assert.equal(delJson.reassignedTo, "Digital Relief");

      const pubJson = await (await fetch(`${BASE}/api/public/content`)).json();
      assert.equal(pubJson.offerings.length, 1);
      assert.equal(pubJson.offerings[0].category, "Digital Relief");
    });

    // 7. CMS Featured Service & Eye Care & Clarity edit, empty arrays, publish, disable/enable, restart persistence
    await check("CMS Featured Service & Eye Care & Clarity publish and preserve empty fields/arrays", async () => {
      const cmsGet = await (await fetch(`${BASE}/api/admin/cms`, { headers: authHeaders() })).json();
      const updatedPayload = {
        ...cmsGet.content,
        expectedUpdatedAt: cmsGet.content.updatedAt,
        featuredServiceVisible: true,
        featuredServiceId: serviceId,
        featuredServiceBadge: "Featured Clinic Session",
        featuredServiceHeading: "Sunrise Palming Session",
        featuredServiceDescription: "Tailored 1-on-1 vision relaxation.",
        featuredServiceImageUrl: "/images/methodology-eye-care.webp",
        featuredServiceImageAlt: "Sunrise Palming alt",
        featuredServiceLocation: "White Town, Pondicherry",
        featuredServiceHighlights: ["Gentle palming", "Screen recovery guide"],
        featuredServicePrimaryLabel: "Explore Session",
        featuredServicePrimaryLink: "/therapies/sunrise-palming-session",
        featuredServiceSecondaryLabel: "Book Session",
        featuredServiceSecondaryLink: "/book/sunrise-palming-session",
        perspectiveVisible: true,
        perspectiveBadge: "",
        perspectiveHeading: "Clarity Without Strain",
        perspectiveDescription: "",
        perspectiveImageUrl: "/images/methodology-eye-care.webp",
        perspectiveImageAlt: "Clarity alt",
        perspectiveFeatures: [],
        perspectiveCtaText: "Our Philosophy",
        perspectiveCtaLink: "/about",
      };
      const putRes = await fetch(`${BASE}/api/admin/cms`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify(updatedPayload),
      });
      assert.equal(putRes.status, 200);

      // Verify public homepage HTML reflects edited Featured Service and does NOT contain old hardcoded strings
      const homeHtml = await (await fetch(`${BASE}/`)).text();
      assert.ok(homeHtml.includes("Featured Clinic Session"));
      assert.ok(homeHtml.includes("Clarity Without Strain"));
      assert.ok(!homeHtml.includes("Dec 5 – Dec 11, 2026"));
      assert.ok(!homeHtml.includes("4 Seats Left"));
      assert.ok(!homeHtml.includes("Reserve Retreat Seat"));
      assert.ok(!homeHtml.includes("Small Cohort (12 Max)"));
      assert.ok(!homeHtml.includes("Ciliary Relaxation &amp; Palming"));
    });

    // 8. Restart server and verify persistence
    await check("Data persists across full server restart", async () => {
      await stopServer(server!);
      server = startServer();
      await waitForReady();

      const pubJson = await (await fetch(`${BASE}/api/public/content`)).json();
      assert.equal(pubJson.offerings.length, 1);
      assert.equal(pubJson.offerings[0].category, "Digital Relief");
      assert.equal(pubJson.siteContent.featuredServiceHeading, "Sunrise Palming Session");
      assert.deepEqual(pubJson.siteContent.perspectiveFeatures, []);
      assert.equal(pubJson.siteContent.perspectiveBadge, "");
    });

    // 9. Disable both sections and confirm hidden on homepage
    await check("Disabling Featured Service and Eye Care & Clarity hides them from public homepage", async () => {
      const cmsGet = await (await fetch(`${BASE}/api/admin/cms`, { headers: authHeaders() })).json();
      const putRes = await fetch(`${BASE}/api/admin/cms`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({
          ...cmsGet.content,
          expectedUpdatedAt: cmsGet.content.updatedAt,
          featuredServiceVisible: false,
          perspectiveVisible: false,
        }),
      });
      assert.equal(putRes.status, 200);

      const homeHtml = await (await fetch(`${BASE}/`)).text();
      const visibleHtml = homeHtml.replace(/<script[\s\S]*?<\/script>/gi, "");
      assert.ok(!visibleHtml.includes("Featured Clinic Session"));
      assert.ok(!visibleHtml.includes("Clarity Without Strain"));
    });

    console.log(`\nALL ${passed}/${passed} LIVE HTTP ACCEPTANCE TESTS PASSED.\n`);
  } finally {
    if (server) await stopServer(server);
    await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
    await conn.end();
  }
}

main().catch((err) => {
  console.error("E2E ACCEPTANCE FAILED:", err);
  process.exit(1);
});
