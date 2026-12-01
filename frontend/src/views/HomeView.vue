<script setup>
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ethers } from 'ethers'
import { useWallet } from '../composables/useWallet'
import CrowdfundingCard from '../components/CrowdfundingCard.vue'
import CrowdfundingArtifact from '../contracts/Crowdfunding.json'

const CROWDFUNDING_ABI = CrowdfundingArtifact.abi

const router = useRouter()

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

const usernameInput = ref('')
const crowdfundings = ref([])
const loadingList = ref(false)
const registering = ref(false)

const importAmount = ref('')
const importingToken = ref(false)

let cleanupAllListeners = null

function goToMyCrowdfundings() {
  router.push('/my-crowdfundings')
}

async function resolveCreatorUsername(factory, ownerAddress, usernameCache) {
  if (!ownerAddress || !factory) return ''
  const key = ownerAddress.toLowerCase()
  if (usernameCache.has(key)) {
    return usernameCache.get(key)
  }

  try {
    const name = await factory.usernames(ownerAddress)
    const clean = typeof name === 'string' ? name.trim() : ''
    usernameCache.set(key, clean)
    return clean
  } catch {
    usernameCache.set(key, '')
    return ''
  }
}

async function fetchSingleCampaign(provider, factory, cloneAddress, usernameCache) {
  const clone = new ethers.Contract(cloneAddress, CROWDFUNDING_ABI, provider)
  const [owner, description, meta, totalRaised, active, claimed] = await Promise.all([
    clone.owner(),
    clone.description(),
    clone.meta(),
    clone.totalRaised(),
    clone.active(),
    clone.claimed(),
  ])

  const creatorUsername = await resolveCreatorUsername(factory, owner, usernameCache)

  return {
    address: cloneAddress,
    owner,
    creatorUsername,
    description,
    meta: meta.toString(),
    totalRaised: totalRaised.toString(),
    active,
    claimed,
  }
}

async function loadCrowdfundings() {
  const provider = getProvider()
  const factory = getFactory()
  if (!provider || !factory) return

  loadingList.value = true

  try {
    const countBN = await factory.getCrowdfundingCount()
    const count = countBN.toNumber()

    if (count <= 0) {
      crowdfundings.value = []
      return
    }

    const addresses = await Promise.all(
      Array.from({ length: count }, (_, index) => factory.crowdfundingContracts(index))
    )

    const usernameCache = new Map()
    const items = await Promise.all(
      addresses.map((cloneAddress) =>
        fetchSingleCampaign(provider, factory, cloneAddress, usernameCache)
      )
    )

    crowdfundings.value = items.filter((item) => Boolean(item.active))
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

async function subscribeHomeEvents() {
  cleanupListeners()

  const provider = getProvider()
  const factory = getFactory()
  if (!provider || !factory || !account.value || !username.value) return

  const cleanups = []

  const onCrowdfundingCreated = async (crowdfundingAddr, ownerAddr, description, meta) => {
    console.log('[Listener HomeView] CrowdfundingCreated:', {
      crowdfundingAddr,
      ownerAddr,
      description,
      meta: meta?.toString(),
    })
    await loadCrowdfundings()
    await subscribeHomeEvents()
  }

  const onTokenImported = async (userAddr, amount, newBalance) => {
    console.log('[Listener HomeView] TokenImported:', {
      userAddr,
      amount: amount?.toString(),
      newBalance: newBalance?.toString(),
    })
    if (
      userAddr &&
      account.value &&
      userAddr.toLowerCase() === account.value.toLowerCase()
    ) {
      await refreshUserInfo()
    }
  }

  factory.on('CrowdfundingCreated', onCrowdfundingCreated)
  factory.on('TokenImported', onTokenImported)

  cleanups.push(() => {
    factory.off('CrowdfundingCreated', onCrowdfundingCreated)
    factory.off('TokenImported', onTokenImported)
  })

  for (const item of crowdfundings.value) {
    const clone = new ethers.Contract(item.address, CROWDFUNDING_ABI, provider)

    const onCampaignUpdated = async (eventName, ...args) => {
      console.log(`[Listener HomeView ${item.address}] ${eventName}:`, args)
      await loadCrowdfundings()
      await subscribeHomeEvents()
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

async function handleRegister() {
  const factory = getFactory()
  if (!factory) return

  const cleanName = usernameInput.value.trim()
  if (!cleanName) {
    setStatus('Digite um nome de usuário.', true)
    return
  }

  registering.value = true
  setStatus('')

  try {
    setStatus('Confirme o cadastro na carteira...')
    const tx = await factory.register(cleanName)
    setStatus('Registrando usuário na blockchain...')
    await tx.wait()

    usernameInput.value = ''
    setStatus('Usuário registrado com sucesso!')
    await refreshUserInfo()
    await loadCrowdfundings()
    await subscribeHomeEvents()
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    registering.value = false
  }
}

async function handleImportToken() {
  const factory = getFactory()
  if (!factory) return

  const amountNum = Number(importAmount.value)
  if (!Number.isFinite(amountNum) || amountNum <= 0 || !Number.isInteger(amountNum)) {
    setStatus('Informe um valor inteiro maior que zero para importar.', true)
    return
  }

  importingToken.value = true
  setStatus('')

  try {
    setStatus('Confirme a importação de saldo na carteira...')
    const tx = await factory.importToken(amountNum)
    setStatus('Atualizando saldo na blockchain...')
    await tx.wait()

    importAmount.value = ''
    setStatus('Saldo importado com sucesso!')
    await refreshUserInfo()
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    importingToken.value = false
  }
}

watch(
  [account, username],
  async ([acc, name]) => {
    cleanupListeners()

    if (!acc || !name || !name.trim()) {
      crowdfundings.value = []
      return
    }

    await loadCrowdfundings()
    await subscribeHomeEvents()
  },
  { immediate: true }
)

onMounted(async () => {
  if (account.value && username.value) {
    await loadCrowdfundings()
    await subscribeHomeEvents()
  }
})

onUnmounted(() => {
  cleanupListeners()
})
</script>

<template>
  <main class="home-view">
    <div v-if="!account" class="hero-card">
      <h1 class="hero-title">Crowdfunding DApp</h1>
      <p class="hero-subtitle">
        Conecte sua carteira para explorar vaquinhas ativas, doar e acompanhar campanhas em tempo real.
      </p>
      <button type="button" class="btn-primary" :disabled="loading" @click="connectWallet">
        {{ loading ? 'Conectando...' : 'Conectar Carteira' }}
      </button>
    </div>

    <template v-else>
      <div class="account-strip">
        <span class="account-chip">
          <strong>Carteira:</strong> <code>{{ account }}</code>
        </span>
      </div>

      <div v-if="loading && !username" class="panel-card">
        <p class="muted-text">Verificando cadastro...</p>
      </div>

      <form v-else-if="!username" class="panel-card register-form" @submit.prevent="handleRegister">
        <h2 class="section-title">Complete seu cadastro</h2>
        <p class="muted-text">Escolha um nome de usuário para começar a usar a plataforma.</p>

        <label for="username-input" class="field-label">Nome de usuário</label>
        <div class="input-row">
          <input
            id="username-input"
            v-model="usernameInput"
            type="text"
            placeholder="Digite seu nome de usuário"
            :disabled="registering || loading"
          />
          <button type="submit" class="btn-primary" :disabled="registering || loading">
            {{ registering ? 'Registrando...' : 'Registrar' }}
          </button>
        </div>
      </form>

      <section v-else>
        <div class="header-card">
          <div class="user-summary">
            <span class="summary-item"><strong>Usuário:</strong> {{ username }}</span>
            <span class="divider">•</span>
            <span class="summary-item"><strong>Saldo disponível:</strong> {{ balance }}</span>
          </div>

          <button type="button" class="btn-secondary" @click="goToMyCrowdfundings">
            Meus Crowdfundings →
          </button>
        </div>

        <form class="panel-card import-form" @submit.prevent="handleImportToken">
          <label for="import-token-input" class="field-label">
            Importar saldo (<code>importToken</code>)
          </label>
          <div class="input-row">
            <input
              id="import-token-input"
              v-model="importAmount"
              type="number"
              min="1"
              step="1"
              placeholder="Quantidade (ex.: 100)"
              :disabled="importingToken"
            />
            <button type="submit" class="btn-primary" :disabled="importingToken">
              {{ importingToken ? 'Importando...' : 'Importar Saldo' }}
            </button>
          </div>
        </form>

        <div class="section-header">
          <h2 class="section-title">Crowdfundings ativos</h2>
          <span v-if="!loadingList" class="count-pill">{{ crowdfundings.length }}</span>
        </div>

        <div v-if="loadingList" class="panel-card">
          <p class="muted-text">Carregando vaquinhas ativas...</p>
        </div>

        <div v-else-if="crowdfundings.length === 0" class="panel-card">
          <p class="muted-text">Nenhum crowdfunding ativo no momento.</p>
        </div>

        <div v-else class="campaign-grid">
          <CrowdfundingCard
            v-for="item in crowdfundings"
            :key="item.address"
            :campaign="item"
          />
        </div>
      </section>
    </template>

    <p v-if="statusMsg" :class="['status-banner', isError ? 'msg-err' : 'msg-ok']">
      {{ statusMsg }}
    </p>
  </main>
</template>

<style scoped>
.home-view {
  max-width: 840px;
  margin: 2rem auto;
  padding: 0 1.25rem 3rem;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  color: #0f172a;
}

.hero-card,
.panel-card {
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  padding: 1.5rem;
  background: #ffffff;
  box-shadow: 0 6px 20px rgba(15, 23, 42, 0.05);
}

.hero-card {
  text-align: center;
  padding: 2.5rem 1.75rem;
}

.hero-title {
  margin: 0 0 0.6rem;
  font-size: 1.85rem;
  font-weight: 800;
  color: #0f172a;
}

.hero-subtitle {
  margin: 0 auto 1.5rem;
  max-width: 480px;
  color: #475569;
  line-height: 1.5;
}

.account-strip {
  margin-bottom: 1rem;
}

.account-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  padding: 0.4rem 0.75rem;
  border-radius: 999px;
  font-size: 0.85rem;
  color: #334155;
  overflow-wrap: anywhere;
}

.header-card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  padding: 1.15rem 1.35rem;
  background: #ffffff;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.04);
  margin-bottom: 1.25rem;
}

.user-summary {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  flex-wrap: wrap;
  font-size: 0.95rem;
  color: #1e293b;
}

.divider {
  color: #94a3b8;
}

.import-form,
.register-form {
  margin-bottom: 1.75rem;
  display: grid;
  gap: 0.6rem;
}

.field-label {
  font-size: 0.92rem;
  font-weight: 600;
  color: #334155;
}

.input-row {
  display: flex;
  gap: 0.65rem;
}

.input-row input {
  flex: 1;
  padding: 0.58rem 0.75rem;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  font-size: 0.95rem;
  color: #0f172a;
}

.input-row input:focus {
  outline: none;
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14);
}

.section-header {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  margin-bottom: 1rem;
}

.section-title {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 700;
  color: #0f172a;
}

.count-pill {
  background: #eff6ff;
  color: #2563eb;
  border: 1px solid #bfdbfe;
  font-size: 0.8rem;
  font-weight: 700;
  padding: 0.15rem 0.55rem;
  border-radius: 999px;
}

.muted-text {
  margin: 0;
  color: #475569;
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

.btn-secondary {
  background: #0f172a;
  color: #ffffff;
}

.btn-secondary:hover:not(:disabled) {
  background: #2563eb;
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

@media (max-width: 600px) {
  .input-row {
    flex-direction: column;
  }
}
</style>