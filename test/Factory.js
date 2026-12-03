const { expect } = require("chai");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");

describe("Factory contract", function () {
  async function deployFactoryFixture() {
    const Factory = await ethers.getContractFactory("Factory");
    const [owner, addr1, addr2] = await ethers.getSigners();

    const hardhatFactory = await Factory.deploy();
    await hardhatFactory.deployed();

    return { Factory, hardhatFactory, owner, addr1, addr2 };
  }

  async function deployCampaignWithDonationFixture() {
    const { Factory, hardhatFactory, owner, addr1, addr2 } = await loadFixture(
      deployFactoryFixture
    );

    await hardhatFactory.register("alice");
    await hardhatFactory.createCrowdfunding("Projeto Teste", 500);
    const campaignAddr = await hardhatFactory.crowdfundingContracts(0);
    const crowdfunding = await ethers.getContractAt("Crowdfunding", campaignAddr);

    await hardhatFactory.connect(addr1).register("bob");
    await hardhatFactory.connect(addr1).importToken(200);
    await hardhatFactory.connect(addr1).donate(150, campaignAddr);

    return {
      Factory,
      hardhatFactory,
      crowdfunding,
      campaignAddr,
      owner,
      addr1,
      addr2,
    };
  }

  describe("Registro de Usuários", function () {
    it("Deve permitir registrar um usuário com sucesso", async function () {
      const { hardhatFactory, owner } = await loadFixture(deployFactoryFixture);

      await hardhatFactory.register("alice");
      expect(await hardhatFactory.usernames(owner.address)).to.equal("alice");
    });

    it("Deve reverter se o nome de usuário estiver vazio", async function () {
      const { hardhatFactory } = await loadFixture(deployFactoryFixture);

      await expect(hardhatFactory.register("")).to.be.revertedWith(
        "Username cannot be empty"
      );
    });

    it("Deve reverter se o usuário tentar se registrar duas vezes", async function () {
      const { hardhatFactory } = await loadFixture(deployFactoryFixture);

      await hardhatFactory.register("alice");
      await expect(hardhatFactory.register("alice2")).to.be.revertedWith(
        "You are already registered"
      );
    });
  });

  describe("Importação de Tokens", function () {
    it("Deve importar tokens, atualizar saldo e emitir evento", async function () {
      const { hardhatFactory, owner } = await loadFixture(deployFactoryFixture);

      await hardhatFactory.register("alice");

      await expect(hardhatFactory.importToken(100))
        .to.emit(hardhatFactory, "TokenImported")
        .withArgs(owner.address, 100, 100);

      expect(await hardhatFactory.balances(owner.address)).to.equal(100);
    });

    it("Deve reverter se usuário não registrado tentar importar tokens", async function () {
      const { hardhatFactory } = await loadFixture(deployFactoryFixture);

      await expect(hardhatFactory.importToken(100)).to.be.revertedWith(
        "You are not registered"
      );
    });

    it("Deve reverter se a quantidade for zero", async function () {
      const { hardhatFactory } = await loadFixture(deployFactoryFixture);

      await hardhatFactory.register("alice");
      await expect(hardhatFactory.importToken(0)).to.be.revertedWith(
        "Amount must be greater than zero"
      );
    });
  });

  describe("Crowdfunding e Doações", function () {
    it("Deve criar uma campanha e incrementar o contador", async function () {
      const { hardhatFactory } = await loadFixture(deployFactoryFixture);

      await hardhatFactory.register("alice");

      await expect(hardhatFactory.createCrowdfunding("Projeto Teste", 500))
        .to.emit(hardhatFactory, "CrowdfundingCreated");

      expect(await hardhatFactory.getCrowdfundingCount()).to.equal(1);
    });

    it("Deve permitir doar e descontar do saldo do doador", async function () {
      const { hardhatFactory, addr1 } = await loadFixture(
        deployCampaignWithDonationFixture
      );

      expect(await hardhatFactory.balances(addr1.address)).to.equal(50);
    });

    it("Deve reverter doação se o saldo for insuficiente", async function () {
      const { hardhatFactory, campaignAddr, addr2 } = await loadFixture(
        deployCampaignWithDonationFixture
      );

      await hardhatFactory.connect(addr2).register("charlie");
      await hardhatFactory.connect(addr2).importToken(50);

      await expect(
        hardhatFactory.connect(addr2).donate(100, campaignAddr)
      ).to.be.revertedWith("Insufficient token balance");
    });
  });

  describe("Reembolsos (refunds)", function () {
    it("Deve reembolsar doadores, desativar campanha e emitir RefundIssued", async function () {
      const { hardhatFactory, crowdfunding, campaignAddr, addr1 } =
        await loadFixture(deployCampaignWithDonationFixture);

      await expect(hardhatFactory.refunds(campaignAddr))
        .to.emit(crowdfunding, "RefundIssued")
        .withArgs(addr1.address, 150);

      expect(await hardhatFactory.balances(addr1.address)).to.equal(200);
      expect(await crowdfunding.donations(addr1.address)).to.equal(0);
      expect(await crowdfunding.totalRaised()).to.equal(0);
      expect(await crowdfunding.active()).to.equal(false);
    });

    it("Deve reverter se quem chamar refunds não for o dono da campanha", async function () {
      const { hardhatFactory, campaignAddr, addr1 } = await loadFixture(
        deployCampaignWithDonationFixture
      );

      await expect(
        hardhatFactory.connect(addr1).refunds(campaignAddr)
      ).to.be.revertedWith("You are not the owner");
    });

    it("Deve reverter se a campanha já estiver inativa", async function () {
      const { hardhatFactory, crowdfunding, campaignAddr } = await loadFixture(
        deployCampaignWithDonationFixture
      );

      await crowdfunding.deactivate();

      await expect(hardhatFactory.refunds(campaignAddr)).to.be.revertedWith(
        "Crowdfunding is not active"
      );
    });
  });

  describe("Saque de Fundos (claimFunds)", function () {
    it("Deve transferir o total arrecadado para o dono e marcar como reivindicado", async function () {
      const { hardhatFactory, crowdfunding, campaignAddr, owner } =
        await loadFixture(deployCampaignWithDonationFixture);

      await expect(hardhatFactory.claimFunds(campaignAddr))
        .to.emit(crowdfunding, "FundsClaimed")
        .withArgs(owner.address, 150);

      expect(await hardhatFactory.balances(owner.address)).to.equal(150);
      expect(await crowdfunding.claimed()).to.equal(true);
      expect(await crowdfunding.active()).to.equal(false);
    });

    it("Deve reverter se quem chamar claimFunds não for o dono da campanha", async function () {
      const { hardhatFactory, campaignAddr, addr1 } = await loadFixture(
        deployCampaignWithDonationFixture
      );

      await expect(
        hardhatFactory.connect(addr1).claimFunds(campaignAddr)
      ).to.be.revertedWith("Voce nao eh o dono");
    });

    it("Deve reverter se os fundos já tiverem sido reivindicados", async function () {
      const { hardhatFactory, campaignAddr } = await loadFixture(
        deployCampaignWithDonationFixture
      );

      await hardhatFactory.claimFunds(campaignAddr);

      await expect(hardhatFactory.claimFunds(campaignAddr)).to.be.revertedWith(
        "Funds already claimed"
      );
    });
  });

  describe("Ativação e Desativação (activate / deactivate)", function () {
    it("Deve desativar uma campanha ativa e emitir CrowdfundingDeactivated", async function () {
      const { crowdfunding } = await loadFixture(deployCampaignWithDonationFixture);

      await expect(crowdfunding.deactivate())
        .to.emit(crowdfunding, "CrowdfundingDeactivated");

      expect(await crowdfunding.active()).to.equal(false);
    });

    it("Deve reverter ao tentar desativar se não for o dono ou se já estiver inativa", async function () {
      const { crowdfunding, addr1 } = await loadFixture(
        deployCampaignWithDonationFixture
      );

      await expect(crowdfunding.connect(addr1).deactivate()).to.be.revertedWith(
        "You are not the owner"
      );

      await crowdfunding.deactivate();
      await expect(crowdfunding.deactivate()).to.be.revertedWith(
        "Crowdfunding is not active"
      );
    });

    it("Deve ativar uma campanha e emitir CrowdfundingActivated", async function () {
      const { crowdfunding } = await loadFixture(deployCampaignWithDonationFixture);

      await crowdfunding.deactivate();

      await expect(crowdfunding.activate())
        .to.emit(crowdfunding, "CrowdfundingActivated");

      expect(await crowdfunding.active()).to.equal(true);
    });

    it("Deve reverter ao tentar ativar se não for o dono ou se os fundos já tiverem sido reivindicados", async function () {
      const { hardhatFactory, crowdfunding, campaignAddr, addr1 } =
        await loadFixture(deployCampaignWithDonationFixture);

      await expect(crowdfunding.connect(addr1).activate()).to.be.revertedWith(
        "You are not the owner"
      );

      await hardhatFactory.claimFunds(campaignAddr);
      await expect(crowdfunding.activate()).to.be.revertedWith(
        "Funds already claimed"
      );
    });
  });
});