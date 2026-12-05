const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
const fs = require('fs');
const path = require('path');

const customEmojiPath = path.resolve(__dirname, 'assets/fonts/seguiemj.ttf');
console.log('Font exists:', fs.existsSync(customEmojiPath));
GlobalFonts.registerFromPath(customEmojiPath, 'ModernSegoeEmoji');

const testCanvas = createCanvas(800, 300);
const ctx = testCanvas.getContext('2d');
ctx.fillStyle = '#222';
ctx.fillRect(0, 0, 800, 300);

ctx.font = '32px ModernSegoeEmoji, "Segoe UI Emoji", sans-serif';
ctx.fillStyle = '#fff';
ctx.fillText('🪐 ⚙️ ⚡ 💠 🌌 🏭 🏢 🌾 🚀 🛸 ✅ ⏳ ⌛ 🎯', 30, 80);

ctx.font = '32px "Segoe UI Emoji", "Microsoft YaHei", sans-serif';
ctx.fillText('🪐 ⚙️ ⚡ 💠 🌌 🏭 🏢 🌾 🚀 🛸 ✅ ⏳ ⌛ 🎯', 30, 160);

ctx.font = '32px "Microsoft YaHei", sans-serif';
ctx.fillText('🪐 ⚙️ ⚡ 💠 🌌 🏭 🏢 🌾 🚀 🛸 ✅ ⏳ ⌛ 🎯', 30, 240);

const buf = testCanvas.toBuffer('image/png');
const outPath = 'C:/Users/11209/.gemini/antigravity/brain/77b032c9-6225-48ad-b9ac-242f97422a22/emoji_check.png';
fs.writeFileSync(outPath, buf);
console.log('Saved emoji_check.png');
