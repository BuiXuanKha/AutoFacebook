import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../../.env") });

const baseUrl =
  process.env.DATABASE_URL ||
  "postgres://postgres:postgres@localhost:5432/autofacebook";

function adminConnectionString(url) {
  const u = new URL(url);
  u.pathname = "/postgres";
  return u.toString();
}

function dbName(url) {
  const name = new URL(url).pathname.replace(/^\//, "") || "autofacebook";
  return name;
}

async function main() {
  const dbUrl = baseUrl;
  const name = dbName(dbUrl);
  const admin = new pg.Client({ connectionString: adminConnectionString(dbUrl) });

  try {
    await admin.connect();
    const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (exists.rowCount === 0) {
      await admin.query(`CREATE DATABASE "${name.replace(/"/g, "")}"`);
      console.log("Đã tạo database:", name);
    } else {
      console.log("Database đã tồn tại:", name);
    }
  } finally {
    await admin.end();
  }

  const migDir = path.join(__dirname, "../migrations");
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort();
  const app = new pg.Client({ connectionString: dbUrl });
  try {
    await app.connect();
    for (const file of files) {
      const sql = fs.readFileSync(path.join(migDir, file), "utf8");
      await app.query(sql);
      console.log("Đã chạy migration", file);
    }
    const r = await app.query("SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_name = 'contacts'");
    console.log("Bảng contacts OK, tables:", r.rows[0].n >= 1 ? "yes" : "no");
  } finally {
    await app.end();
  }
}

main().catch((e) => {
  console.error("Lỗi init DB:", e.message);
  process.exit(1);
});