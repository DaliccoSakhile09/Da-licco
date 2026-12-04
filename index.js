const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, delay } = require("@whiskeysockets/baileys");
const pino = require("pino");
const fs = require("fs");
const path = require("path");
const config = require("./config");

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
    try {
        const fileCmds = require(commandsFile);
        Object.assign(commands, fileCmds);
        console.log("✅ Loaded commands.js file");
    } catch (e) {
        console.log("❌ Failed commands.js:", e.message);
    }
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
        browser: ["DA LICCO ⚡", "Chrome
