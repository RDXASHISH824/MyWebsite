const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const sharp = require("sharp");

async function main() {
  const archive = path.resolve("optimized_images.zip");
  const outputDir = path.resolve("public/optimized_images/responsive");
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "hp-interiors-images-"));
  if (!fs.existsSync(archive)) throw new Error("optimized_images.zip is missing from the repository.");
  const unzip = spawnSync("unzip", ["-q", archive, "-d", tempDir], { stdio: "inherit" });
  if (unzip.status !== 0) throw new Error("Could not extract optimized_images.zip.");

  function walk(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });
  }
  const candidates = walk(tempDir).filter(file => /\.(webp|jpe?g|png)$/i.test(file));
  const targets = fs.readdirSync("public/optimized_images")
    .filter(name => /\.(webp|jpe?g|png)$/i.test(name) && !/^logo/i.test(name));
  fs.mkdirSync(outputDir, { recursive: true });
  const widths = [320, 480, 768, 1200];
  let created = 0;
  let totalBefore = 0;
  let totalAfter = 0;

  for (const name of targets) {
    const source = candidates.find(file => path.basename(file).toLowerCase() === name.toLowerCase());
    if (!source) {
      console.warn("Archive does not contain " + name + "; leaving original untouched.");
      continue;
    }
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
  if (!created) throw new Error("No responsive image variants were generated. Check the archive contents.");
  console.log(JSON.stringify({ createdVariants: created, sourceBytes: totalBefore, variantBytes: totalAfter, outputDir }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
