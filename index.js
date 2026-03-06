require("dotenv").config()

const {
default: makeWASocket,
DisconnectReason,
useMultiFileAuthState,
fetchLatestBaileysVersion,
downloadContentFromMessage
} = require("@whiskeysockets/baileys")

const fs = require("fs")
const P = require("pino")
const chalk = require("chalk")
const axios = require("axios")

const OWNER = process.env.OWNER_NUMBER
const PREFIX = process.env.PREFIX || "."
const BOTNAME = process.env.BOT_NAME || "XTREAM TECH BOT"
const OPENAI_KEY = process.env.OPENAI_API_KEY

// ===== DATABASE =====

const DB_FILE = "./database/database.json"

let db = {
users:{},
groups:{},
premium:[],
banned:[],
warnings:{}
}

if(fs.existsSync(DB_FILE)){
try{
db = JSON.parse(fs.readFileSync(DB_FILE))
}catch{
console.log("⚠️ Failed to parse database.json, starting fresh.")
}
}

function saveDB(){
fs.writeFileSync(DB_FILE, JSON.stringify(db,null,2))
}

// ===== UTIL =====

function isOwner(id){
return id.includes(OWNER)
}

function isPremium(id){
return db.premium.includes(id)
}

function isAdmin(participants,id){
let admins = participants.filter(p=>p.admin!==null).map(p=>p.id)
return admins.includes(id)
}

function addWarning(user){
if(!db.warnings[user]) db.warnings[user]=0
db.warnings[user]++
}

function resetWarnings(user){
db.warnings[user]=0
}

// ===== GPT FUNCTION =====

async function askGPT(question){

try{

let res = await axios.post(
"https://api.openai.com/v1/chat/completions",
{
model:"gpt-4o-mini",
messages:[{role:"user",content:question}]
},
{
headers:{
Authorization:`Bearer ${OPENAI_KEY}`
}
}
)

return res.data.choices[0].message.content

}catch(err){
return "❌ GPT request failed."
}

}

// ===== DOWNLOAD VIEW ONCE =====

async function downloadViewOnce(msg){

let type = Object.keys(msg)[0]

const stream = await downloadContentFromMessage(msg[type], type==="viewOnceMessageV2"?"image":"video")

let buffer = Buffer.from([])

for await(const chunk of stream){
buffer = Buffer.concat([buffer,chunk])
}

return buffer

}

// ===== START BOT =====

async function startBot(){

const {state, saveCreds} = await useMultiFileAuthState("session")

const {version} = await fetchLatestBaileysVersion()

const sock = makeWASocket({

logger:P({level:"silent"}),

printQRInTerminal:true,

auth:state,

version

})

sock.ev.on("creds.update", saveCreds)

console.log(chalk.green(`
╔════════════════════════════════════╗
║  🚀 ${BOTNAME} v4 STARTED
╚════════════════════════════════════╝
`))

// ===== MESSAGE HANDLER =====

sock.ev.on("messages.upsert", async ({messages})=>{

try{

const msg = messages[0]

if(!msg.message) return

const from = msg.key.remoteJid
const sender = msg.key.participant || from
const isGroup = from.endsWith("@g.us")

let body =
msg.message.conversation ||
msg.message.extendedTextMessage?.text ||
""

if(!body.startsWith(PREFIX)) return

const command = body.slice(1).split(" ")[0].toLowerCase()
const args = body.split(" ").slice(1)

let groupMetadata
let participants

if(isGroup){

groupMetadata = await sock.groupMetadata(from)
participants = groupMetadata.participants

}

// ===== OWNER COMMANDS =====

if(command==="addprem"){

if(!isOwner(sender)) return

let user = args[0]+"@s.whatsapp.net"

db.premium.push(user)

saveDB()

sock.sendMessage(from,{text:"✅ User added to premium"})

}

if(command==="delprem"){

if(!isOwner(sender)) return

let user = args[0]+"@s.whatsapp.net"

db.premium = db.premium.filter(x=>x!==user)

saveDB()

sock.sendMessage(from,{text:"❌ Premium removed"})

}

if(command==="ban"){

if(!isOwner(sender)) return

let user = args[0]+"@s.whatsapp.net"

db.banned.push(user)

saveDB()

sock.sendMessage(from,{text:"🚫 User banned"})

}

// ===== PREMIUM COMMANDS =====

if(command==="ai"){

if(!isPremium(sender)){

return sock.sendMessage(from,{text:"💎 Premium only command"})
}

let question = args.join(" ")

if(!question) return sock.sendMessage(from,{text:"Ask something."})

let reply = await askGPT(question)

sock.sendMessage(from,{text:reply})

}

// ===== VIEW ONCE DOWNLOAD =====

if(command==="vv"){

if(!isPremium(sender)){

return sock.sendMessage(from,{text:"💎 Premium feature"})
}

let quoted = msg.message.extendedTextMessage?.contextInfo?.quotedMessage

if(!quoted) return

let buffer = await downloadViewOnce(quoted)

sock.sendMessage(from,{image:buffer})

}

// ===== GROUP ADMIN COMMANDS =====

if(command==="kick"){

if(!isGroup) return

if(!isAdmin(participants,sender)) return

let user = args[0]+"@s.whatsapp.net"

await sock.groupParticipantsUpdate(from,[user],"remove")

}

if(command==="promote"){

if(!isGroup) return

if(!isAdmin(participants,sender)) return

let user = args[0]+"@s.whatsapp.net"

await sock.groupParticipantsUpdate(from,[user],"promote")

}

if(command==="demote"){

if(!isGroup) return

if(!isAdmin(participants,sender)) return

let user = args[0]+"@s.whatsapp.net"

await sock.groupParticipantsUpdate(from,[user],"demote")

}

// ===== ANTI LINK =====

if(isGroup){

if(body.includes("chat.whatsapp.com")){

if(isAdmin(participants,sender)) return

addWarning(sender)

sock.sendMessage(from,{text:"⚠️ Link detected. Warning issued."})

if(db.warnings[sender]>=3){

await sock.groupParticipantsUpdate(from,[sender],"remove")

}

saveDB()

}

}

}catch(e){

console.log("ERROR:",e)

}

})

// ===== CONNECTION UPDATE =====

sock.ev.on("connection.update", (update)=>{

const {connection,lastDisconnect} = update

if(connection==="close"){

const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut

if(shouldReconnect){

startBot()

}

}

})

}

// ===== AUTO SAVE DATABASE =====

setInterval(()=>{
saveDB()
},30000)

// ===== START =====

startBot()
