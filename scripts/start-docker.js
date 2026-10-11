const { execSync, spawn } = require("child_process");

const DOCKER_DESKTOP = "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe";
const POLL_MS = 2000;
const TIMEOUT_MS = 120000;

function dockerReady() {
  try {
    execSync("docker info", { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (dockerReady()) return;

  console.log("Docker Desktop parado. Abrindo...");
  spawn(DOCKER_DESKTOP, [], { detached: true, stdio: "ignore" }).unref();

  const start = Date.now();
  while (!dockerReady()) {
    if (Date.now() - start > TIMEOUT_MS) {
      console.error("Docker nao respondeu em 2min. Abra manualmente e rode de novo.");
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  console.log("Docker pronto.");
}

main();
