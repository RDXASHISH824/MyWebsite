const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");

async function main() {
  const sourceDir = path.resolve("public/optimized_images");
  const outputDir = path.join(sourceDir, "responsive");
  if (!fs.existsSync(sourceDir)) throw new Error("public/optimized_images is missing.");

  const targets = fs.readdirSync(sourceDir)
    .filter(name => /\.(webp|jpe?g|png)$/i.test(name) && !/^logo/i.test(name));
  fs.mkdirSync(outputDir, { recursive: true });
  const widths = [320, 480, 768, 1200];
  let created = 0;
  let totalBefore = 0;
  let totalAfter = 0;

  for (const name of targets) {
    const source = path.join(sourceDir, name);
    const metadata = await sharp(source, { failOn: "none" }).metadata();
    if (!metadata.width || !metadata.height) continue;
    totalBefore += fs.statSync(source).size;
    const actualWidths = [...new Set(widths.map(width => Math.min(width, metadata.width)))].filter(width => width >= 240);
    for (const width of actualWidths) {
      const outName = path.basename(name, path.extname(name)) + "-" + width + ".webp";
      const outPath = path.join(outputDir, outName);
      await sharp(source)
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 78, effort: 5, smartSubsample: true })
        .toFile(outPath);
      totalAfter += fs.statSync(outPath).size;
      created++;
    }
  }
  if (!created) throw new Error("No responsive image variants were generated.");
  console.log(JSON.stringify({ createdVariants: created, sourceBytes: totalBefore, variantBytes: totalAfter, outputDir }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
