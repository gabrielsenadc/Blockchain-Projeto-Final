const fs = require("fs");
const path = require("path");

async function main() {
  if (network.name === "hardhat") {
    console.warn(
      "You are trying to deploy a contract to the Hardhat Network, which " +
        "gets automatically created and destroyed every time. Use the Hardhat " +
        "option '--network localhost'"
    );
  }

  const [deployer] = await ethers.getSigners();
  console.log("Network:", network.name);
  console.log("Deploying contracts with account:", await deployer.getAddress());
  console.log("Account balance:", (await deployer.getBalance()).toString());

  const Factory = await ethers.getContractFactory("Factory");
  const factory = await Factory.deploy();
  await factory.deployed();

  console.log("Factory address:", factory.address);

  saveFrontendFiles(factory);
}

function saveFrontendFiles(factory) {
  const contractsDir = path.join(__dirname, "..", "frontend", "src", "contracts");

  fs.mkdirSync(contractsDir, { recursive: true });

  fs.writeFileSync(
    path.join(contractsDir, "contract-address.json"),
    JSON.stringify({ Factory: factory.address }, null, 2)
  );

  const factoryArtifact = artifacts.readArtifactSync("Factory");
  fs.writeFileSync(
    path.join(contractsDir, "Factory.json"),
    JSON.stringify(factoryArtifact, null, 2)
  );

  // Opcional: salva também o artifact do Crowdfunding caso queira usar no frontend
  if (artifacts.artifactExists("Crowdfunding")) {
    const crowdfundingArtifact = artifacts.readArtifactSync("Crowdfunding");
    fs.writeFileSync(
      path.join(contractsDir, "Crowdfunding.json"),
      JSON.stringify(crowdfundingArtifact, null, 2)
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
