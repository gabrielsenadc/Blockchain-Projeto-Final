<script setup>
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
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

async function fetchSingleCampaign(provider, cloneAddress) {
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

    const items = await Promise.all(
      addresses.map((cloneAddress) => fetchSingleCampaign(provider, cloneAddress))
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
    const receipt = await tx.wait()

    let importedDetails = ''
    for (const log of receipt.logs || []) {
      try {
        const parsed = factory.interface.parseLog(log)
        if (parsed.name === 'TokenImported') {
          console.log('[Evento TokenImported]:', parsed.args)
          const amountArg = parsed.args.amount?.toString()
          const newBalanceArg = parsed.args.newBalance?.toString()
          if (amountArg || newBalanceArg) {
            importedDetails = ` (importado: ${amountArg || amountNum}${
              newBalanceArg ? `, novo saldo: ${newBalanceArg}` : ''
            })`
          }
          break
        }
      } catch {
        // Ignora logs de outros contratos ou eventos
      }
    }

    importAmount.value = ''
    setStatus(`Saldo importado com sucesso!${importedDetails}`)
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
    <template v-if="!account">
      <button type="button" :disabled="loading" @click="connectWallet">
        {{ loading ? 'Conectando...' : 'Conectar Carteira' }}
      </button>
    </template>

    <template v-else>
      <p><strong>Carteira:</strong> {{ account }}</p>

      <p v-if="loading && !username">Verificando cadastro...</p>

      <form v-else-if="!username" @submit.prevent="handleRegister">
        <label for="username-input">Nome de usuário</label>
        <input
          id="username-input"
          v-model="usernameInput"
          type="text"
          placeholder="Digite seu nome de usuário"
          :disabled="registering || loading"
        />
        <button type="submit" :disabled="registering || loading">
          {{ registering ? 'Registrando...' : 'Registrar' }}
        </button>
      </form>

      <section v-else>
        <div class="header-row">
          <div>
            <p class="user-line"><strong>Usuário:</strong> {{ username }}</p>
            <p class="user-line"><strong>Saldo disponível:</strong> {{ balance }}</p>
          </div>
          <button type="button" class="btn-link" @click="goToMyCrowdfundings">
            Meus Crowdfundings
          </button>
        </div>

        <form class="import-form" @submit.prevent="handleImportToken">
          <label for="import-token-input">Importar saldo (importToken)</label>
          <div class="import-row">
            <input
              id="import-token-input"
              v-model="importAmount"
              type="number"
              min="1"
              step="1"
              placeholder="Quantidade (ex.: 100)"
              :disabled="importingToken"
            />
            <button type="submit" :disabled="importingToken">
              {{ importingToken ? 'Importando...' : 'Importar Saldo' }}
            </button>
          </div>
        </form>

        <h2>Crowdfundings ativos</h2>

        <p v-if="loadingList">Carregando vaquinhas ativas...</p>
        <p v-else-if="crowdfundings.length === 0">Nenhum crowdfunding ativo no momento.</p>

        <div v-else class="campaign-grid">
          <CrowdfundingCard
            v-for="item in crowdfundings"
            :key="item.address"
            :campaign="item"
          />
        </div>
      </section>
    </template>

    <p v-if="statusMsg" :class="isError ? 'msg-err' : 'msg-ok'">
      {{ statusMsg }}
    </p>
  </main>
</template>

<style scoped>
.home-view {
  max-width: 780px;
  margin: 2rem auto;
  padding: 0 1rem;
  font-family: sans-serif;
}

.header-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
}

.user-line {
  margin: 0.2rem 0;
}

.btn-link {
  padding: 0.5rem 0.9rem;
  cursor: pointer;
}

.import-form {
  margin: 1rem 0 1.5rem;
  padding: 0.9rem 1rem;
  border: 1px solid #d1d5db;
  border-radius: 8px;
  background: #f9fafb;
  display: grid;
  gap: 0.5rem;
}

.import-row {
  display: flex;
  gap: 0.5rem;
}

.import-row input {
  flex: 1;
  padding: 0.5rem;
}

.import-row button {
  padding: 0.5rem 0.9rem;
  cursor: pointer;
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