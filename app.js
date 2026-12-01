"use strict";

const config = window.fundTrailConfig;
const abi = [
    "function campaignCount() view returns (uint256)",
    "function getCampaign(uint256) view returns ((address owner,string title,uint256 goal,uint256 deadline,uint256 reviewWindow,uint256 raised,uint256 supporters,uint256 paid,uint256 refunded,uint256 active,uint256 proofDeadline))",
    "function getMilestones(uint256) view returns ((string title,uint256 budget,string proof,uint256 voteEnds,uint256 yes,uint256 no,bool paid)[])",
    "function stage(uint256) view returns (uint8)",
    "function refunded(uint256,address) view returns (bool)",
    "function contributionOf(uint256,address) view returns (uint256)",
    "function voted(uint256,uint256,address) view returns (bool)",
    "function refundAvailable(uint256,address) view returns (uint256)",
    "function createCampaign(string,uint256,uint256,uint256,string[],uint256[]) returns (uint256)",
    "function contribute(uint256) payable",
    "function submitProof(uint256,uint256,string)",
    "function vote(uint256,uint256,bool)",
    "function release(uint256,uint256)",
    "function claimRefund(uint256)",
    "event CampaignCreated(uint256 indexed id,address indexed owner)",
    "event Funded(uint256 indexed id,address indexed supporter,uint256 amount)",
    "event Released(uint256 indexed id,uint256 indexed milestone,uint256 amount)",
    "event Refunded(uint256 indexed id,address indexed supporter,uint256 amount)"
];

const byId = id => document.getElementById(id);
const selector = byId("campaigns");
const project = byId("project");
const stages = ["ระดมทุน", "รอหลักฐาน", "เปิดโหวต", "อนุมัติแล้ว · รอจ่าย", "เปิดคืนเงิน", "จบโครงการ"];
let contract, provider, account;
let pending = false;
let refreshVersion = 0;

function element(tag, text, parent, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    parent.append(node);
    return node;
}

function message(text) {
    byId("message").textContent = text;
}

function errorText(error) {
    return error.reason || error.shortMessage || error.message;
}

function eth(amount) {
    const digits = window.ethers ? ethers.formatEther(amount) : String(amount);
    return digits + " ETH";
}

function timeLeft(timestamp) {
    const seconds = Math.max(0, Number(timestamp) - Math.floor(Date.now() / 1000));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    return hours + " ชม. " + minutes + " นาที " + seconds % 60 + " วิ";
}

function action(parent, text, handler) {
    const button = element("button", text, parent);
    button.type = "button";
    button.addEventListener("click", handler);
}

function input(parent, labelText, placeholder) {
    const label = element("label", labelText, parent);
    const field = element("input", undefined, label);
    field.placeholder = placeholder;
    return field;
}

async function transact(method, args, after) {
    if (pending) return;
    pending = true;
    message("ยืนยันธุรกรรมใน Wallet แล้วรอผลบนเครือข่าย");
    try {
        const tx = await contract[method](...args);
        const receipt = await tx.wait();
        if (after) await after(receipt);
        message("บันทึกธุรกรรมแล้ว");
        await refresh();
    } catch (error) {
        message(errorText(error));
    } finally {
        pending = false;
    }
}

async function connect() {
    if (!window.ethereum) throw new Error("ติดตั้ง MetaMask เพื่อเชื่อม Wallet");
    if (!window.ethers) throw new Error("โหลด ethers.js ไม่สำเร็จ");
    if (!ethers.isAddress(config.address)) throw new Error("ใส่ Contract Address ใน config.js ก่อนเชื่อม");
    provider = new ethers.BrowserProvider(window.ethereum);
    await provider.send("eth_requestAccounts", []);
    const network = await provider.getNetwork();
    if (network.chainId !== BigInt(config.chainId)) throw new Error("เปลี่ยนเครือข่ายใน MetaMask เป็น Sepolia");
    if (await provider.getCode(config.address) === "0x") throw new Error("ไม่พบ Smart Contract ที่ Address นี้");
    const signer = await provider.getSigner();
    contract = new ethers.Contract(config.address, abi, signer);
    account = await signer.getAddress();
    byId("connect").textContent = account.slice(0, 6) + "…" + account.slice(-4);
    byId("create").hidden = false;
    message("");
    await refresh();
}

function demo() {
    byId("create").hidden = true;
    selector.replaceChildren(new Option("ชุดตรวจคุณภาพน้ำชุมชน (ตัวอย่าง)", "demo"));
    selector.disabled = true;
    const box = element("article", undefined, project, "panel");
    element("h2", "ชุดตรวจคุณภาพน้ำชุมชน", box);
    element("p", "ตัวอย่างการแสดงผล · ระดมทุน 0.002 / 0.003 ETH", box);
    const grid = element("div", undefined, box, "grid");
    const timeline = element("ol", undefined, grid, "timeline");
    for (const [title, budget] of [["สร้างต้นแบบ", "0.001 ETH"], ["ทดสอบภาคสนาม", "0.002 ETH"]]) {
        const row = element("li", undefined, timeline, "panel");
        element("h3", title, row);
        element("p", budget + " · รอระดมทุน", row);
    }
    const ledger = element("aside", undefined, grid, "panel");
    element("h2", "เงินในโครงการ", ledger);
    element("p", "รับเข้า 0.002 ETH", ledger);
    element("p", "จ่ายแล้ว 0 ETH", ledger);
    element("p", "คงเหลือ 0.002 ETH", ledger);
}

async function refresh() {
    const version = ++refreshVersion;
    const previous = selector.value;
    const count = Number(await contract.campaignCount());
    const start = Math.max(0, count - 30);
    const entries = await Promise.all(Array.from({ length: count - start }, (_, offset) =>
        contract.getCampaign(start + offset)));
    if (version !== refreshVersion) return;
    selector.replaceChildren(...entries.map((entry, index) => new Option(entry.title, start + index)).reverse());
    selector.disabled = count === 0;
    if (previous !== "" && Number(previous) >= start && Number(previous) < count) selector.value = previous;
    if (!count) {
        project.replaceChildren();
        element("p", "ยังไม่มีแคมเปญ สร้างแคมเปญแรกได้ด้านบน", project, "panel");
        return;
    }
    await showCampaign();
}

async function showCampaign() {
    const version = ++refreshVersion;
    const id = selector.value;
    const [campaign, milestones, state, contributed, refund] = await Promise.all([
        contract.getCampaign(id), contract.getMilestones(id), contract.stage(id),
        contract.contributionOf(id, account), contract.refundAvailable(id, account)
    ]);
    const owner = campaign.owner.toLowerCase() === account.toLowerCase();
    const hasVoted = state === 2n && contributed > 0n && await contract.voted(id, campaign.active, account);
    if (version !== refreshVersion || id !== selector.value) return;
    project.replaceChildren();
    const heading = element("section", undefined, project, "panel");
    element("h2", campaign.title, heading);
    element("p", stages[Number(state)], heading);
    element("p", "ระดมทุนได้ " + eth(campaign.raised) + " จาก " + eth(campaign.goal), heading);
    element("p", "ยอดสนับสนุนของคุณ " + eth(contributed), heading);
    const bar = element("progress", undefined, heading);
    bar.max = 100;
    bar.value = Number(campaign.raised * 100n / campaign.goal);
    bar.setAttribute("aria-label", "สัดส่วนยอดระดมทุน");
    if (state === 0n) {
        addClock(heading, "เหลือเวลาระดมทุน", campaign.deadline);
        if (!owner) {
            const amount = input(heading, "จำนวน ETH", "0.001");
            action(heading, "สนับสนุน", () => {
                try { void transact("contribute", [id, { value: ethers.parseEther(amount.value.trim()) }]); }
                catch (error) { message(errorText(error)); }
            });
        }
    }
    if (refund > 0n) action(heading, "ขอคืน " + eth(refund), () => transact("claimRefund", [id]));
    const grid = element("div", undefined, project, "grid");
    const left = element("section", undefined, grid);
    element("h2", "ไทม์ไลน์งวดงาน", left);
    const timeline = element("ol", undefined, left, "timeline");
    milestones.forEach((milestone, index) => {
        const row = element("li", undefined, timeline, "panel");
        const active = BigInt(index) === campaign.active;
        element("h3", (index + 1) + ". " + milestone.title, row);
        element("p", eth(milestone.budget) + " · " + (milestone.paid ? "จ่ายแล้ว" : active ? stages[Number(state)] : state === 4n ? "ยุติ" : "รอถึงงวด"), row);
        if (milestone.proof) {
            element("p", "หลักฐาน " + milestone.proof, row, "proof");
            element("p", "เห็นชอบ " + milestone.yes + " · คัดค้าน " + milestone.no +
                " · ต้องเห็นชอบ " + (campaign.supporters - campaign.supporters / 3n) + " เสียง", row);
        }
        if (!active) return;
        if (state === 1n) addClock(row, "เหลือเวลาส่งหลักฐาน", campaign.proofDeadline);
        if (state === 2n) addClock(row, "เหลือเวลาโหวต", milestone.voteEnds);
        if (owner && state === 1n) {
            const proof = input(row, "หลักฐาน", "ลิงก์หรือรายละเอียดผลงาน");
            action(row, "ส่งหลักฐาน", () => transact("submitProof", [id, index, proof.value.trim()]));
        }
        if (state === 2n && contributed > 0n && !hasVoted) {
            const buttons = element("div", undefined, row, "actions");
            action(buttons, "เห็นชอบ", () => transact("vote", [id, index, true]));
            action(buttons, "คัดค้าน", () => transact("vote", [id, index, false]));
        }
        if (state === 2n && hasVoted) element("p", "คุณโหวตงวดนี้แล้ว", row);
        if (state === 3n) action(row, "จ่ายเงินงวดนี้", () => transact("release", [id, index]));
    });
    const ledger = element("aside", undefined, grid, "panel");
    element("h2", "เงินในโครงการ", ledger);
    element("p", "รับเข้า " + eth(campaign.raised), ledger);
    element("p", "จ่ายตามงวด " + eth(campaign.paid), ledger);
    element("p", "คืนแล้ว " + eth(campaign.refunded), ledger);
    element("p", "คงเหลือ " + eth(campaign.raised - campaign.paid - campaign.refunded), ledger);
    element("h3", "ประวัติธุรกรรม", ledger);
    await loadLedger(id, ledger);
}

function addClock(parent, label, time) {
    const node = element("p", label + " " + timeLeft(time), parent);
    node.dataset.deadline = String(time);
    node.dataset.label = label;
}

async function loadLedger(id, parent) {
    const list = element("ol", undefined, parent, "ledger");
    const sync = element("p", "กำลังโหลดประวัติธุรกรรม", parent);
    try {
        const names = ["Funded", "Released", "Refunded"];
        const labels = ["รับเงินสนับสนุน", "จ่ายเงินงวด", "คืนเงิน"];
        const latest = await provider.getBlockNumber();
        const start = Math.max(config.deploymentBlock, latest - 8999);
        const rows = await Promise.all(names.map(async (name, index) => {
            const logs = await contract.queryFilter(contract.filters[name](id), start, latest);
            return logs.map(log => ({ log, label: labels[index] }));
        }));
        for (const { log, label } of rows.flat().sort((a, b) =>
            b.log.blockNumber - a.log.blockNumber || b.log.index - a.log.index)) {
            const row = element("li", undefined, list);
            const link = element("a", label + " " + eth(log.args.amount), row);
            link.href = "https://sepolia.etherscan.io/tx/" + log.transactionHash;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
        }
        sync.textContent = list.children.length ? "" : "ยังไม่มีธุรกรรมในช่วงที่แสดง";
        if (start > config.deploymentBlock) sync.textContent += " · แสดงย้อนหลัง 9,000 บล็อก";
    } catch {
        sync.textContent = "โหลดประวัติจากเครือข่ายไม่สำเร็จ ลองเลือกโครงการใหม่";
    }
}

byId("connect").addEventListener("click", () => connect().catch(error => message(errorText(error))));
selector.addEventListener("change", () => showCampaign().catch(error => message(errorText(error))));
byId("create-form").addEventListener("submit", event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
        const lines = form.get("milestones").trim().split(/\r?\n/).filter(line => line.trim());
        const titles = [], budgets = [];
        for (const line of lines) {
            const parts = line.split("|").map(part => part.trim());
            if (parts.length !== 2 || !parts[0]) throw new Error("ใส่ชื่องวดและงบ คั่นด้วย |");
            titles.push(parts[0]);
            budgets.push(ethers.parseEther(parts[1]));
        }
        const goal = ethers.parseEther(form.get("goal").trim());
        if (budgets.reduce((sum, budget) => sum + budget, 0n) !== goal) throw new Error("งบรวมต้องเท่ากับเป้าระดมทุน");
        void transact("createCampaign", [form.get("title").trim(), goal, Number(form.get("funding")) * 60,
            Number(form.get("review")) * 60, titles, budgets], async () => {
            byId("create-form").reset();
            byId("create").open = false;
            selector.value = "";
        });
    } catch (error) {
        message(errorText(error));
    }
});

setInterval(() => {
    const expired = [...document.querySelectorAll("[data-deadline]")].filter(node => {
        node.textContent = node.dataset.label + " " + timeLeft(node.dataset.deadline);
        return Date.now() >= Number(node.dataset.deadline) * 1000 && !node.dataset.expired;
    });
    expired.forEach(node => { node.dataset.expired = "true"; });
    if (contract && expired.length) void showCampaign().catch(error => message(errorText(error)));
}, 1000);

if (window.ethereum) {
    for (const eventName of ["accountsChanged", "chainChanged"]) {
        window.ethereum.on(eventName, () => {
            if (contract) window.location.reload();
        });
    }
}
demo();
