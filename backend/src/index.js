import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import landOwners from "./routes/landOwners.js";
import posting from "./routes/posting.js";
import captures from "./routes/captures.js";
import { requireApiToken } from "./middleware/auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../../.env") });

const app = express();
const port = process.env.PORT || 3847;

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.use("/api/land-owners", requireApiToken, landOwners);
app.use("/api/posting", requireApiToken, posting);
app.use("/api/captures", requireApiToken, captures);

app.listen(port, () => {
  console.log(`API chạy tại http://localhost:${port}`);
});