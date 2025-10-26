// server.js — DECOBOT MVP (με fixed /api/moodboard + fallback)
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import OpenAI from "openai";

dotenv.config();
const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));

if (!process.env.OPENAI_API_KEY) {
  console.error("❌ Λείπει το OPENAI_API_KEY στο .env (π.χ. OPENAI_API_KEY=sk-xxxx)");
  process.exit(1);
}

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

/* ============================
   AI Λογική — Text Προτάσεις
   ============================ */
const systemPrompt = `
Είσαι έμπειρος διακοσμητής. Δώσε σύντομες, εφαρμόσιμες προτάσεις.
Δομή:
1) Concept & παλέτα (3-5 χρώματα, HEX/RAL αν γίνεται)
2) Διάταξη επίπλων (bullets)
3) Λίστα αγορών (<=10) με ενδεικτική τιμή & κατάστημα (GR/CY)
4) Σύνολο κόστους (εύρος)
5) 3 low-cost εναλλακτικές.
Σαφής, χωρίς φλυαρία.
`;

app.post("/api/suggest", async (req, res) => {
  try {
    const { style, roomNotes, budget } = req.body || {};
    const userPrompt = `
Στυλ: ${style || "minimal"}
Σημειώσεις: ${roomNotes || "σαλόνι ~18 τ.μ., βόρειος προσανατολισμός, γκρι καναπές"}
Budget: ${budget || "600-900 €"}
Παρήγαγε πρόταση σύμφωνα με τη δομή.
`;

    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.5,
    });

    const text = completion.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error("Empty AI response");
    res.json({ ok: true, result: text });
  } catch (err) {
    console.error("SUGGEST ERROR:", err?.response?.data || err?.message || err);
    res.status(500).json({
      ok: false,
      error: err?.response?.data?.error?.message || err?.message || "AI error",
    });
  }
});

/* =========================================
   AI Εικόνα — Moodboard με οικονομία + fallback
   ========================================= */
app.post("/api/moodboard", async (req, res) => {
  const { style } = req.body || {};
  const prompt = `Interior moodboard ${style || "minimal"}: neutral walls, natural wood, matte black accents, cozy textiles, daylight collage`;

  try {
    // Προσπάθησε πρώτα με μικρότερη εικόνα (512x512) για χαμηλότερο κόστος
    const img = await openai.images.generate({
      model: "gpt-image-1",
      prompt,
      size: "512x512",
      response_format: "b64_json", // ζήτα καθαρά base64
    });

    const b64 = img.data?.[0]?.b64_json;
    if (!b64) throw new Error("No image returned");
    return res.json({ ok: true, url: `data:image/png;base64,${b64}` });
  } catch (err) {
    console.warn("MOODBOARD IMAGE ERROR, falling back:", err?.response?.data || err?.message || err);

    // Fallback: moodboard-παλέτα ΧΩΡΙΣ image API (πάντα λειτουργεί)
    try {
      const palette = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: "Δώσε 5 HEX χρώματα για παλέτα interrior." },
          { role: "user", content: `Στυλ: ${style || "minimal"} — επέστρεψε μόνο HEX, χωρισμένα με κενό.` }
        ],
        temperature: 0.4,
      });

      const hexes = (palette.choices?.[0]?.message?.content || "")
        .match(/#[0-9a-fA-F]{6}\b/g) || ["#EAEAEA","#C8C8C8","#A0A0A0","#787878","#505050"];

      // Δημιουργία απλού SVG “moodboard” παλέτας (ως data URL)
      const W = 1024, H = 256, sw = W / hexes.length;
      const rects = hexes.map((h,i)=>`<rect x="${i*sw}" y="0" width="${sw}" height="${H}" fill="${h}"/>`).join("");
      const labels = hexes.map((h,i)=>`<text x="${i*sw+sw/2}" y="${H-16}" font-size="28" text-anchor="middle" fill="#000" font-family="Arial" style="paint-order:stroke;stroke:#fff;stroke-width:3">${h}</text>`).join("");
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
        <rect width="100%" height="100%" fill="#ffffff"/>${rects}${labels}</svg>`;
      const dataUrl = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);

      return res.json({ ok: true, url: dataUrl, note: "palette-fallback" });
    } catch (e2) {
      console.error("MOODBOARD FALLBACK ERROR:", e2?.response?.data || e2?.message || e2);
      return res.status(500).json({ ok:false, error:"Image error (and fallback failed)" });
    }
  }
});

/* ============================
   Απλή Home σελίδα για δοκιμές
   ============================ */
app.get("/", (_, res) => {
  res.send(`
  <html><body style="font-family:system-ui; max-width:720px; margin:40px auto;">
    <h1>DECOBOT — MVP</h1>
    <p>Συμπλήρωσε και πάτα "Πρόταση" ή "Moodboard".</p>

    <label>Στυλ</label><br/>
    <input id="style" placeholder="minimal / boho / industrial" style="width:100%; padding:8px;"/><br/><br/>

    <label>Σημειώσεις χώρου</label><br/>
    <textarea id="notes" rows="6" style="width:100%; padding:8px;"
      placeholder="π.χ. σαλόνι 18 τ.μ., βόρειος προσανατολισμός, έχω ήδη γκρι καναπέ, θέλω πιο ζεστό αποτέλεσμα"></textarea><br/><br/>

    <label>Budget (€)</label><br/>
    <input id="budget" placeholder="600-900" style="width:100%; padding:8px;"/><br/><br/>

    <button onclick="go()" style="padding:10px 16px;">Πρόταση</button>
    <button onclick="mood()" style="padding:10px 16px; margin-left:8px;">Moodboard</button>

    <pre id="out" style="white-space:pre-wrap; background:#f6f6f6; padding:12px; margin-top:16px;"></pre>
    <div id="imgWrap" style="margin-top:16px;"></div>

    <script>
      async function go(){
        const body = {
          style: document.getElementById('style').value,
          roomNotes: document.getElementById('notes').value,
          budget: document.getElementById('budget').value
        };
        const r = await fetch('/api/suggest',{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body: JSON.stringify(body)
        });
        const j = await r.json();
        document.getElementById('out').textContent = j.ok ? j.result : ('Error: '+j.error);
      }

      async function mood(){
        const body = { style: document.getElementById('style').value };
        const r = await fetch('/api/moodboard',{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body: JSON.stringify(body)
        });
        const j = await r.json();
        document.getElementById('imgWrap').innerHTML = j.ok
          ? '<img src="'+j.url+'" alt="moodboard" style="max-width:100%; border:1px solid #eee;"/>'
          : ('Image error: '+j.error);
      }
    </script>
  </body></html>
  `);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("🚀 Decobot online: http://localhost:" + PORT));
