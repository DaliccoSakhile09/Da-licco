const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, delay } = require("@whiskeysockets/baileys");
const pino = require("pino");
const fs = require("fs");
const path = require("path");
const express = require("express");
const config = require("./config");

// ===== WEBSITE FOR PAIRING CODE =====
const app = express();
let pairingCode = "";
let botStatus = "Starting...";

app.get("/", (req, res) => {
  res.send(`
  <html><head><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="5">
  <style>body{background:#0f0f0f;color:white;font-family:sans-serif;text-align:center;padding:30px} .box{background:#1a1a1a;padding:25px;border-radius:15px} h1{color:#00ff88} .code{font-size:42px;letter-spacing:8px;background:#000;padding:15px;border-radius:10px;color:#00ff88;font-weight:bold} p{color:#aaa}</style>
  </head><body>
  <div class="box">
  <h1>DA LICCO ⚡</h1>
  <p>Status: ${botStatus}</p>
  ${pairingCode ? `<p>Your Pairing Code:</p><div class="code">${pairingCode}</div><p>WhatsApp > Linked Devices > Link with phone number<br>Enter this code</p>` : `<p>Waiting for pairing code...<br>Refresh in 5 sec</p>`}
  <p>Owner: ${config.OWNER_NUMBER}</p>
  </div></body></html>`);
});

app.get("/pair", (req, res) => res.json({ code: pairingCode, status: botStatus }));
app.get("/ping", (req, res) => res.send("DA LICCO IS ALIVE ⚡"));

const PORT = config.PORT || process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🌐 Website running on port ${PORT}`));

// ===== LOAD PLUGINS + COMMANDS =====
let commands = {};
function loadFolder(folderName) {
    const folderPath = path.join(__dirname, folderName);
    if (!fs.existsSync(folderPath)) return;
    fs.readdirSync(folderPath).forEach(file => {
        if (file.endsWith(".js")) {
            try {
                const fullPath = path.join(folderPath, file);
                delete require.cache[require.resolve(fullPath)];
                const cmd = require(fullPath);
                const name = (cmd.name || file.replace(".js", "")).toLowerCase();
                commands[name] = cmd;
                if (cmd.alias) cmd.alias.forEach(a => commands[a.toLowerCase()] = cmd);
                console.log(`✅ Loaded ${folderName}: ${name}`);
            } catch (e) {
                console.log(`❌ Failed ${folderName}/${file}:`, e.message);
            }
        }
    });
}
loadFolder("plugins");
loadFolder("commands");
const commandsFile = path.join(__dirname, "commands.js");
if (fs.existsSync(commandsFile)) {
    try { Object.assign(commands, require(commandsFile)); console.log("✅ Loaded commands.js"); } catch(e){ console.log("❌ Failed commands.js:", e.message); }
}

async function startBot() {
    const sessionId = config.SESSION_ID || "auth";
    const { state, saveCreds } = await useMultiFileAuthState(sessionId);
    const sock = makeWASocket({
        auth: state,
        logger: pino({ level: "silent" }),
        printQRInTerminal: false,
        markOnlineOnConnect: true,
        generateHighQualityLinkPreview: true,
        browser: ["DA LICCO ⚡", "Chrome", "1.0.0"]
    });

    if (!state.creds.registered) {
        botStatus = "Waiting for pairing...";
        setTimeout(async () => {
            try {
                const rawNumber = config.OWNER_NUMBER || "27786436908";
                const phoneNumber = String(rawNumber).replace(/[^0-9]/g, "");
                const code = await sock.requestPairingCode(phoneNumber);
                pairingCode = code;
                botStatus = "Pairing code ready!";
                console.log(`\n🔑 PAIRING CODE: ${code}\n`);
            } catch (e) {
                console.log("Pairing error:", e.message);
                botStatus = "Pairing error: " + e.message;
            }
        }, 3000);
    } else {
        botStatus = "Already paired, connecting...";
    }

    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", async (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === "close") {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            botStatus = "Disconnected, reconnecting...";
            if (shouldReconnect) { await delay(5000); startBot(); }
            else { botStatus = "Logged out - delete auth folder"; pairingCode = ""; console.log("❌ Logged out"); }
        } else if (connection === "open") {
            botStatus = "✅ Connected!";
            pairingCode = "";
            console.log("✅ DA LICCO ⚡ Connected!");
            console.log(`✅ Loaded ${Object.keys(commands).length} commands`);
        }
    });

    sock.ev.on("messages.upsert", async ({ messages }) => {
        const m = messages[0];
        if (!m.message || m.key.fromMe) return;
        const from = m.key.remoteJid;
        const isGroup = from.endsWith("@g.us");
        const body = m.message.conversation || m.message.extendedTextMessage?.text || m.message.imageMessage?.caption || m.message.videoMessage?.caption || "";
        const prefix = config.PREFIX || ".";
        if (!body.startsWith(prefix)) return;
        const args = body.slice(prefix.length).trim().split(/ +/);
        const commandName = args.shift().toLowerCase();
        const cmd = commands[commandName];
        if (!cmd) return;
        const reply = (text) => sock.sendMessage(from, { text }, { quoted: m });
        try {
            if (typeof cmd === "function") await cmd(sock, m, args, config, { reply, isGroup, from, prefix });
            else if (typeof cmd.run === "function") await cmd.run(sock, m, args, config, { reply, isGroup, from, prefix });
            else if (typeof cmd.execute === "function") await cmd.execute(sock, m, args, config, { reply, isGroup, from, prefix });
        } catch (e) {
            console.log(`Command ${commandName} error:`, e.message);
            await reply(`❌ Error in ${commandName}: ${e.message}`);
        }
    });
}
startBot();
