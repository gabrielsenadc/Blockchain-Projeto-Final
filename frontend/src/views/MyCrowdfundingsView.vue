<script setup>
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { ethers } from 'ethers'
import { useWallet } from '../composables/useWallet'
import CrowdfundingCard from '../components/CrowdfundingCard.vue'

const CROWDFUNDING_ABI = [
  'function owner() view returns (address)',
  'function description() view returns (string)',
  'function meta() view returns (uint256)',
  'function totalRaised() view returns (uint256)',
  'function active() view returns (bool)',
  'function claimed() view returns (bool)',
  'event DonationReceived(address indexed donor, uint256 amount, uint256 newTotalRaised)',
  'event FundsClaimed(address indexed owner, uint256 amount)',
  'event RefundIssued(address indexed donor, uint256 amount)',
  'event CrowdfundingActivated(address indexed owner)',
  'event CrowdfundingDeactivated(address indexed owner)',
]

const {
  account,
  username,
  balance,
  loading,
  statusMsg,
  isError,
  getProvider,
  getFactory,
  setStatus,
  getErrMsg,
  connectWallet,
  refreshUserInfo,
} = useWallet()

const myCrowdfundings = ref([])
const loadingList = ref(false)

const showCreateForm = ref(false)
const newDescription = ref('')
const newMeta = ref('')
const creating = ref(false)

let cleanupAllListeners = null

async function loadMyCrowdfundings() {
  const provider = getProvider()
  const factory = getFactory()
  if (!provider || !factory || !account.value) return

  loadingList.value = true

  try {
    const countBN = await factory.getCrowdfundingCount()
    const count = countBN.toNumber()

    if (count <= 0) {
      myCrowdfundings.value = []
      return
    }

    const addresses = await Promise.all(
      Array.from({ length: count }, (_, index) => factory.crowdfundingContracts(index))
    )

    const allItems = await Promise.all(
      addresses.map(async (cloneAddress) => {
        const clone = new ethers.Contract(cloneAddress, CROWDFUNDING_ABI, provider)
        const [owner, description, meta, totalRaised, active, claimed] = await Promise.all([
          clone.owner(),
          clone.description(),
          clone.meta(),
          clone.totalRaised(),
          clone.active(),
          clone.claimed(),
        ])

        return {
          address: cloneAddress,
          owner,
          description,
          meta: meta.toString(),
          totalRaised: totalRaised.toString(),
          active,
          claimed,
        }
      })
    )

    const currentAccount = account.value.toLowerCase()
    myCrowdfundings.value = allItems.filter(
      (item) => item.owner && item.owner.toLowerCase() === currentAccount
    )
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    loadingList.value = false
  }
}

function cleanupListeners() {
  if (cleanupAllListeners) {
    cleanupAllListeners()
    cleanupAllListeners = null
  }
}

async function subscribeMyCrowdfundingsEvents() {
  cleanupListeners()

  const provider = getProvider()
  const factory = getFactory()
  if (!provider || !factory || !account.value || !username.value) return

  const cleanups = []

  const onCrowdfundingCreated = async (crowdfundingAddr, ownerAddr) => {
    console.log('[Listener MyCrowdfundingsView] CrowdfundingCreated:', {
      crowdfundingAddr,
      ownerAddr,
    })
    if (
      ownerAddr &&
      account.value &&
      ownerAddr.toLowerCase() === account.value.toLowerCase()
    ) {
      await loadMyCrowdfundings()
      await subscribeMyCrowdfundingsEvents()
    }
  }

  factory.on('CrowdfundingCreated', onCrowdfundingCreated)
  cleanups.push(() => {
    factory.off('CrowdfundingCreated', onCrowdfundingCreated)
  })

  for (const item of myCrowdfundings.value) {
    const clone = new ethers.Contract(item.address, CROWDFUNDING_ABI, provider)

    const onCampaignUpdated = async (eventName, ...args) => {
      console.log(`[Listener MyCrowdfundingsView ${item.address}] ${eventName}:`, args)
      await loadMyCrowdfundings()
      await subscribeMyCrowdfundingsEvents()
    }

    const onDonation = (...args) => onCampaignUpdated('DonationReceived', ...args)
    const onClaim = (...args) => onCampaignUpdated('FundsClaimed', ...args)
    const onRefund = (...args) => onCampaignUpdated('RefundIssued', ...args)
    const onActivate = (...args) => onCampaignUpdated('CrowdfundingActivated', ...args)
    const onDeactivate = (...args) => onCampaignUpdated('CrowdfundingDeactivated', ...args)

    clone.on('DonationReceived', onDonation)
    clone.on('FundsClaimed', onClaim)
    clone.on('RefundIssued', onRefund)
    clone.on('CrowdfundingActivated', onActivate)
    clone.on('CrowdfundingDeactivated', onDeactivate)

    cleanups.push(() => {
      clone.off('DonationReceived', onDonation)
      clone.off('FundsClaimed', onClaim)
      clone.off('RefundIssued', onRefund)
      clone.off('CrowdfundingActivated', onActivate)
      clone.off('CrowdfundingDeactivated', onDeactivate)
    })
  }

  cleanupAllListeners = () => {
    for (const fn of cleanups) {
      fn()
    }
  }
}

async function handleCreateCrowdfunding() {
  const factory = getFactory()
  if (!factory) return

  const desc = newDescription.value.trim()
  const metaNum = Number(newMeta.value)

  if (!desc) {
    setStatus('Informe uma descrição para a vaquinha.', true)
    return
  }
  if (!Number.isFinite(metaNum) || metaNum <= 0 || !Number.isInteger(metaNum)) {
    setStatus('Informe uma meta inteira maior que zero.', true)
    return
  }

  creating.value = true
  setStatus('')

  try {
    setStatus('Confirme a criação da vaquinha na carteira...')
    const tx = await factory.createCrowdfunding(desc, metaNum)
    setStatus('Criando clone do crowdfunding na blockchain...')
    const receipt = await tx.wait()

    let createdAddress = ''
    for (const log of receipt.logs || []) {
      try {
        const parsed = factory.interface.parseLog(log)
        if (parsed.name === 'CrowdfundingCreated') {
          console.log('[Evento CrowdfundingCreated]:', parsed.args)
          createdAddress = parsed.args.crowdfunding || ''
          break
        }
      } catch {
        // Ignora logs de outros contratos ou eventos
      }
    }

    newDescription.value = ''
    newMeta.value = ''
    showCreateForm.value = false
    setStatus(
      createdAddress
        ? `Crowdfunding criado com sucesso! Contrato: ${createdAddress}`
        : 'Crowdfunding criado com sucesso!'
    )

    await refreshUserInfo()
    await loadMyCrowdfundings()
    await subscribeMyCrowdfundingsEvents()
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    creating.value = false
  }
}

watch(
  [account, username],
  async ([acc, name]) => {
    cleanupListeners()

    if (!acc || !name || !name.trim()) {
      myCrowdfundings.value = []
      return
    }

    await loadMyCrowdfundings()
    await subscribeMyCrowdfundingsEvents()
  },
  { immediate: true }
)

onMounted(async () => {
  if (account.value && username.value) {
    await loadMyCrowdfundings()
    await subscribeMyCrowdfundingsEvents()
  }
})

onUnmounted(() => {
  cleanupListeners()
})
</script>

<template>
  <main class="my-crowdfundings-view">
    <template v-if="!account">
      <button type="button" :disabled="loading" @click="connectWallet">
        {{ loading ? 'Conectando...' : 'Conectar Carteira' }}
      </button>
    </template>

    <template v-else-if="!username">
      <p><strong>Carteira:</strong> {{ account }}</p>
      <p>Você precisa registrar um nome de usuário na Home antes de criar ou gerenciar vaquinhas.</p>
      <RouterLink to="/">Ir para a Home</RouterLink>
    </template>

    <section v-else>
      <div class="top-bar">
        <div>
          <h2>Meus Crowdfundings</h2>
          <p class="subtitle">
            <strong>Usuário:</strong> {{ username }} | <strong>Saldo:</strong> {{ balance }}
          </p>
        </div>

        <button
          type="button"
          class="btn-primary"
          :disabled="creating"
          @click="showCreateForm = !showCreateForm"
        >
          {{ showCreateForm ? 'Fechar formulário' : '+ Novo Crowdfunding' }}
        </button>
      </div>

      <form v-if="showCreateForm" class="create-form" @submit.prevent="handleCreateCrowdfunding">
        <h3>Criar novo crowdfunding</h3>

        <label for="desc-input">Descrição</label>
        <input
          id="desc-input"
          v-model="newDescription"
          type="text"
          placeholder="Ex.: Compra de equipamentos para o laboratório"
          :disabled="creating"
        />

        <label for="meta-input">Meta</label>
        <input
          id="meta-input"
          v-model="newMeta"
          type="number"
          min="1"
          step="1"
          placeholder="Ex.: 500"
          :disabled="creating"
        />

        <div class="form-actions">
          <button type="submit" :disabled="creating">
            {{ creating ? 'Criando...' : 'Confirmar Criação' }}
          </button>
          <button type="button" :disabled="creating" @click="showCreateForm = false">
            Cancelar
          </button>
        </div>
      </form>

      <p v-if="loadingList">Carregando seus crowdfundings...</p>
      <p v-else-if="myCrowdfundings.length === 0">
        Você ainda não criou nenhum crowdfunding. Clique em <strong>+ Novo Crowdfunding</strong> para começar.
      </p>

      <div v-else class="campaign-grid">
        <CrowdfundingCard
          v-for="item in myCrowdfundings"
          :key="item.address"
          :campaign="item"
        />
      </div>
    </section>

    <p v-if="statusMsg" :class="isError ? 'msg-err' : 'msg-ok'">
      {{ statusMsg }}
    </p>
  </main>
</template>

<style scoped>
.my-crowdfundings-view {
  max-width: 780px;
  margin: 2rem auto;
  padding: 0 1rem;
  font-family: sans-serif;
}

.top-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  margin-bottom: 1.5rem;
}

.subtitle {
  margin: 0.25rem 0 0;
  color: #4b5563;
}

.btn-primary {
  padding: 0.6rem 1rem;
  cursor: pointer;
}

.create-form {
  border: 1px solid #d1d5db;
  border-radius: 10px;
  padding: 1rem;
  margin-bottom: 1.5rem;
  display: grid;
  gap: 0.6rem;
}

.create-form h3 {
  margin: 0;
}

.create-form input {
  padding: 0.5rem;
}

.form-actions {
  display: flex;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

.campaign-grid {
  display: grid;
  gap: 1rem;
}

.msg-err {
  color: #b91c1c;
}

.msg-ok {
  color: #15803d;
}
</style>