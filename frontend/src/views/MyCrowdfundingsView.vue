<script setup>
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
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
    await tx.wait()

    newDescription.value = ''
    newMeta.value = ''
    showCreateForm.value = false
    setStatus('Crowdfunding criado com sucesso!')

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
  document.title = 'Crowdfunding DApp'
  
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
    <nav class="nav-row">
      <RouterLink to="/" class="nav-link">← Voltar para Home</RouterLink>
    </nav>

    <div v-if="!account" class="panel-card">
      <p class="muted-text">Conecte sua carteira para gerenciar seus crowdfundings.</p>
      <button type="button" class="btn-primary" :disabled="loading" @click="connectWallet">
        {{ loading ? 'Conectando...' : 'Conectar Carteira' }}
      </button>
    </div>

    <div v-else-if="!username" class="panel-card">
      <p class="meta-line"><strong>Carteira:</strong> <code>{{ account }}</code></p>
      <p class="muted-text">
        Você precisa registrar um nome de usuário na Home antes de criar ou gerenciar vaquinhas.
      </p>
      <RouterLink to="/" class="btn-primary btn-link-inline">Ir para a Home</RouterLink>
    </div>

    <section v-else>
      <div class="top-bar">
        <div>
          <h2 class="page-title">Meus Crowdfundings</h2>
          <div class="user-summary">
            <span><strong>Usuário:</strong> {{ username }}</span>
            <span class="divider">•</span>
            <span><strong>Saldo:</strong> {{ balance }}</span>
          </div>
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

      <form v-if="showCreateForm" class="panel-card create-form" @submit.prevent="handleCreateCrowdfunding">
        <h3 class="form-title">Criar novo crowdfunding</h3>

        <label for="desc-input" class="field-label">Descrição</label>
        <input
          id="desc-input"
          v-model="newDescription"
          type="text"
          placeholder="Ex.: Compra de equipamentos para o laboratório"
          :disabled="creating"
        />

        <label for="meta-input" class="field-label">Meta</label>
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
          <button type="submit" class="btn-primary" :disabled="creating">
            {{ creating ? 'Criando...' : 'Confirmar Criação' }}
          </button>
          <button
            type="button"
            class="btn-ghost"
            :disabled="creating"
            @click="showCreateForm = false"
          >
            Cancelar
          </button>
        </div>
      </form>

      <div v-if="loadingList" class="panel-card">
        <p class="muted-text">Carregando seus crowdfundings...</p>
      </div>

      <div v-else-if="myCrowdfundings.length === 0" class="panel-card">
        <p class="muted-text">
          Você ainda não criou nenhum crowdfunding. Clique em <strong>+ Novo Crowdfunding</strong> para começar.
        </p>
      </div>

      <div v-else class="campaign-grid">
        <CrowdfundingCard
          v-for="item in myCrowdfundings"
          :key="item.address"
          :campaign="item"
        />
      </div>
    </section>

    <p v-if="statusMsg" :class="['status-banner', isError ? 'msg-err' : 'msg-ok']">
      {{ statusMsg }}
    </p>
  </main>
</template>

<style scoped>
.my-crowdfundings-view {
  max-width: 840px;
  margin: 2rem auto;
  padding: 0 1.25rem 3rem;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  color: #0f172a;
}

.nav-row {
  margin-bottom: 1.25rem;
}

.nav-link {
  color: #2563eb;
  text-decoration: none;
  font-weight: 600;
  font-size: 0.92rem;
}

.nav-link:hover {
  text-decoration: underline;
}

.top-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  padding: 1.25rem 1.35rem;
  background: #ffffff;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.04);
  margin-bottom: 1.5rem;
}

.page-title {
  margin: 0 0 0.35rem;
  font-size: 1.45rem;
  font-weight: 700;
  color: #0f172a;
}

.user-summary {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  flex-wrap: wrap;
  font-size: 0.92rem;
  color: #475569;
}

.divider {
  color: #94a3b8;
}

.panel-card {
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  padding: 1.5rem;
  background: #ffffff;
  box-shadow: 0 6px 20px rgba(15, 23, 42, 0.05);
}

.create-form {
  margin-bottom: 1.5rem;
  display: grid;
  gap: 0.65rem;
}

.form-title {
  margin: 0 0 0.25rem;
  font-size: 1.15rem;
  font-weight: 700;
  color: #0f172a;
}

.field-label {
  font-size: 0.9rem;
  font-weight: 600;
  color: #334155;
}

.create-form input {
  padding: 0.58rem 0.75rem;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  font-size: 0.95rem;
  color: #0f172a;
}

.create-form input:focus {
  outline: none;
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14);
}

.form-actions {
  display: flex;
  gap: 0.75rem;
  margin-top: 0.5rem;
  flex-wrap: wrap;
}

.meta-line {
  margin: 0 0 0.5rem;
}

.muted-text {
  margin: 0 0 1rem;
  color: #475569;
  line-height: 1.5;
}

.campaign-grid {
  display: grid;
  gap: 1rem;
}

button {
  font-family: inherit;
  font-size: 0.92rem;
  font-weight: 600;
  padding: 0.58rem 1.05rem;
  border-radius: 8px;
  border: 1px solid transparent;
  cursor: pointer;
  transition: background 0.18s ease, opacity 0.18s ease, transform 0.12s ease;
}

button:active:not(:disabled) {
  transform: scale(0.99);
}

button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-primary {
  background: #2563eb;
  color: #ffffff;
}

.btn-primary:hover:not(:disabled) {
  background: #1d4ed8;
}

.btn-ghost {
  background: #f1f5f9;
  color: #334155;
  border-color: #cbd5e1;
}

.btn-ghost:hover:not(:disabled) {
  background: #e2e8f0;
}

.btn-link-inline {
  display: inline-block;
  text-decoration: none;
}

code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.84em;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  padding: 0.12rem 0.4rem;
  border-radius: 6px;
  color: #1e293b;
}

.status-banner {
  margin-top: 1.25rem;
  padding: 0.8rem 1rem;
  border-radius: 10px;
  font-size: 0.92rem;
  font-weight: 500;
}

.msg-err {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
}

.msg-ok {
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  color: #15803d;
}
</style>