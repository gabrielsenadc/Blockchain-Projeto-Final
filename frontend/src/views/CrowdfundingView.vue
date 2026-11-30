<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ethers } from 'ethers'
import { useWallet } from '../composables/useWallet'

const CROWDFUNDING_ABI = [
  'function owner() view returns (address)',
  'function factoryAddress() view returns (address)',
  'function description() view returns (string)',
  'function meta() view returns (uint256)',
  'function totalRaised() view returns (uint256)',
  'function active() view returns (bool)',
  'function claimed() view returns (bool)',
  'function donors(uint256) view returns (address)',
  'function donations(address) view returns (uint256)',
  'function activate()',
  'function deactivate()',
  'event DonationReceived(address indexed donor, uint256 amount, uint256 newTotalRaised)',
  'event FundsClaimed(address indexed owner, uint256 amount)',
  'event RefundIssued(address indexed donor, uint256 amount)',
  'event CrowdfundingActivated(address indexed owner)',
  'event CrowdfundingDeactivated(address indexed owner)',
]

const route = useRoute()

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

const campaignAddress = computed(() => String(route.params.id || ''))
const isValidAddress = computed(() => ethers.utils.isAddress(campaignAddress.value))

const campaign = ref(null)
const donorRows = ref([])
const loadingCampaign = ref(false)

const showDonateForm = ref(false)
const donateAmount = ref('')
const txPending = ref(false)

let cleanupCampaignListeners = null

const isOwner = computed(() => {
  if (!account.value || !campaign.value?.owner) return false
  return account.value.toLowerCase() === campaign.value.owner.toLowerCase()
})

const ownerDisplay = computed(() => {
  if (!campaign.value?.owner) return ''
  const name = campaign.value.ownerUsername || 'Sem username'
  return `${name} (${campaign.value.owner})`
})

const canDonate = computed(() => {
  return Boolean(campaign.value && campaign.value.active && !campaign.value.claimed)
})

const canClaimFunds = computed(() => {
  return Boolean(
    isOwner.value &&
      campaign.value &&
      !campaign.value.claimed &&
      Number(campaign.value.totalRaised) > 0
  )
})

const canRefund = computed(() => {
  return Boolean(
    isOwner.value &&
      campaign.value &&
      campaign.value.active &&
      !campaign.value.claimed
  )
})

const canActivate = computed(() => {
  return Boolean(
    isOwner.value &&
      campaign.value &&
      !campaign.value.claimed &&
      !campaign.value.active
  )
})

const canDeactivate = computed(() => {
  return Boolean(
    isOwner.value &&
      campaign.value &&
      !campaign.value.claimed &&
      campaign.value.active
  )
})

function formatShortAddress(addr) {
  if (!addr || addr.length < 10) return addr || ''
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`
}

async function fetchAllDonors(clone, factory) {
  const addresses = []
  let index = 0

  while (true) {
    try {
      const donorAddr = await clone.donors(index)
      addresses.push(donorAddr)
      index++
    } catch {
      break
    }
  }

  const rows = await Promise.all(
    addresses.map(async (donorAddr) => {
      const [amountBN, donorUsername] = await Promise.all([
        clone.donations(donorAddr),
        factory.usernames(donorAddr),
      ])

      return {
        address: donorAddr,
        username: donorUsername || 'Sem username',
        amount: amountBN.toString(),
      }
    })
  )

  return rows
}

async function loadCampaignDetails() {
  const provider = getProvider()
  const factory = getFactory()

  if (!provider || !factory || !isValidAddress.value) {
    campaign.value = null
    donorRows.value = []
    return
  }

  loadingCampaign.value = true

  try {
    const code = await provider.getCode(campaignAddress.value)
    if (code === '0x') {
      campaign.value = null
      donorRows.value = []
      setStatus('Nenhum contrato encontrado no endereço informado.', true)
      return
    }

    const clone = new ethers.Contract(campaignAddress.value, CROWDFUNDING_ABI, provider)
    const [owner, factoryAddr, description, meta, totalRaised, active, claimed] =
      await Promise.all([
        clone.owner(),
        clone.factoryAddress(),
        clone.description(),
        clone.meta(),
        clone.totalRaised(),
        clone.active(),
        clone.claimed(),
      ])

    const ownerUsername = await factory.usernames(owner)

    campaign.value = {
      address: campaignAddress.value,
      owner,
      ownerUsername,
      factoryAddress: factoryAddr,
      description,
      meta: meta.toString(),
      totalRaised: totalRaised.toString(),
      active,
      claimed,
    }

    donorRows.value = await fetchAllDonors(clone, factory)
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    loadingCampaign.value = false
  }
}

function subscribeCampaignEvents() {
  cleanupCampaignEvents()

  const provider = getProvider()
  if (!provider || !isValidAddress.value || !account.value || !username.value) return

  const clone = new ethers.Contract(campaignAddress.value, CROWDFUNDING_ABI, provider)

  const onDonationReceived = async (donor, amount, newTotalRaised) => {
    console.log('[Listener CrowdfundingView] DonationReceived:', {
      donor,
      amount: amount?.toString(),
      newTotalRaised: newTotalRaised?.toString(),
    })
    setStatus(
      `Nova doação recebida (${amount?.toString()})! Atualizando campanha...`
    )
    await Promise.all([refreshUserInfo(), loadCampaignDetails()])
  }

  const onFundsClaimed = async (ownerAddr, amount) => {
    console.log('[Listener CrowdfundingView] FundsClaimed:', {
      ownerAddr,
      amount: amount?.toString(),
    })
    setStatus(`Fundos resgatados (${amount?.toString()})! Atualizando campanha...`)
    await Promise.all([refreshUserInfo(), loadCampaignDetails()])
  }

  const onRefundIssued = async (donor, amount) => {
    console.log('[Listener CrowdfundingView] RefundIssued:', {
      donor,
      amount: amount?.toString(),
    })
    setStatus(`Reembolso emitido para doador (${amount?.toString()})!`)
    await Promise.all([refreshUserInfo(), loadCampaignDetails()])
  }

  const onCrowdfundingActivated = async (ownerAddr) => {
    console.log('[Listener CrowdfundingView] CrowdfundingActivated:', { ownerAddr })
    setStatus('Campanha ativada! Atualizando dados...')
    await loadCampaignDetails()
  }

  const onCrowdfundingDeactivated = async (ownerAddr) => {
    console.log('[Listener CrowdfundingView] CrowdfundingDeactivated:', { ownerAddr })
    setStatus('Campanha desativada! Atualizando dados...')
    await loadCampaignDetails()
  }

  clone.on('DonationReceived', onDonationReceived)
  clone.on('FundsClaimed', onFundsClaimed)
  clone.on('RefundIssued', onRefundIssued)
  clone.on('CrowdfundingActivated', onCrowdfundingActivated)
  clone.on('CrowdfundingDeactivated', onCrowdfundingDeactivated)

  cleanupCampaignListeners = () => {
    clone.off('DonationReceived', onDonationReceived)
    clone.off('FundsClaimed', onFundsClaimed)
    clone.off('RefundIssued', onRefundIssued)
    clone.off('CrowdfundingActivated', onCrowdfundingActivated)
    clone.off('CrowdfundingDeactivated', onCrowdfundingDeactivated)
  }
}

function cleanupCampaignEvents() {
  if (cleanupCampaignListeners) {
    cleanupCampaignListeners()
    cleanupCampaignListeners = null
  }
}

function getCloneWithSigner() {
  const provider = getProvider()
  if (!provider || !isValidAddress.value) return null
  const signer = provider.getSigner()
  return new ethers.Contract(campaignAddress.value, CROWDFUNDING_ABI, signer)
}

async function handleDonate() {
  const factory = getFactory()
  const provider = getProvider()
  if (!factory || !provider || !isValidAddress.value) return

  const amountNum = Number(donateAmount.value)
  if (!Number.isFinite(amountNum) || amountNum <= 0 || !Number.isInteger(amountNum)) {
    setStatus('Informe um valor inteiro maior que zero para doar.', true)
    return
  }

  txPending.value = true
  setStatus('')

  try {
    setStatus('Confirme a doação na carteira...')
    const tx = await factory.donate(amountNum, campaignAddress.value)
    setStatus('Processando doação na blockchain...')
    await tx.wait()

    donateAmount.value = ''
    showDonateForm.value = false
    setStatus('Doação realizada com sucesso!')

    await Promise.all([refreshUserInfo(), loadCampaignDetails()])
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    txPending.value = false
  }
}

async function handleClaimFunds() {
  const factory = getFactory()
  if (!factory || !isValidAddress.value) return

  txPending.value = true
  setStatus('')

  try {
    setStatus('Confirme o resgate dos fundos na carteira...')
    const tx = await factory.claimFunds(campaignAddress.value)
    setStatus('Resgatando fundos na blockchain...')
    await tx.wait()

    showDonateForm.value = false
    setStatus('Fundos resgatados com sucesso!')
    await Promise.all([refreshUserInfo(), loadCampaignDetails()])
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    txPending.value = false
  }
}

async function handleRefunds() {
  const factory = getFactory()
  if (!factory || !isValidAddress.value) return

  txPending.value = true
  setStatus('')

  try {
    setStatus('Confirme o estorno dos doadores na carteira...')
    const tx = await factory.refunds(campaignAddress.value)
    setStatus('Processando estornos na blockchain...')
    await tx.wait()

    showDonateForm.value = false
    setStatus('Reembolsos preparados e saldo devolvido aos doadores!')
    await Promise.all([refreshUserInfo(), loadCampaignDetails()])
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    txPending.value = false
  }
}

async function handleActivate() {
  const cloneWithSigner = getCloneWithSigner()
  if (!cloneWithSigner || !canActivate.value) return

  txPending.value = true
  setStatus('')

  try {
    setStatus('Confirme a ativação da campanha na carteira...')
    const tx = await cloneWithSigner.activate()
    setStatus('Ativando campanha na blockchain...')
    await tx.wait()

    setStatus('Campanha ativada com sucesso!')
    await loadCampaignDetails()
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    txPending.value = false
  }
}

async function handleDeactivate() {
  const cloneWithSigner = getCloneWithSigner()
  if (!cloneWithSigner || !canDeactivate.value) return

  txPending.value = true
  setStatus('')

  try {
    setStatus('Confirme a desativação da campanha na carteira...')
    const tx = await cloneWithSigner.deactivate()
    setStatus('Desativando campanha na blockchain...')
    await tx.wait()

    showDonateForm.value = false
    setStatus('Campanha desativada com sucesso!')
    await loadCampaignDetails()
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    txPending.value = false
  }
}

watch(
  [account, username, campaignAddress],
  async ([acc, name]) => {
    cleanupCampaignEvents()

    if (!acc || !name || !name.trim()) {
      campaign.value = null
      donorRows.value = []
      return
    }

    await loadCampaignDetails()
    subscribeCampaignEvents()
  },
  { immediate: true }
)

onMounted(async () => {
  if (account.value && username.value && isValidAddress.value) {
    await loadCampaignDetails()
    subscribeCampaignEvents()
  }
})

onUnmounted(() => {
  cleanupCampaignEvents()
})
</script>

<template>
  <main class="crowdfunding-view">
    <div class="nav-row">
      <RouterLink to="/">← Voltar para Home</RouterLink>
      <RouterLink v-if="account && username" to="/my-crowdfundings">Meus Crowdfundings</RouterLink>
    </div>

    <template v-if="!account">
      <button type="button" :disabled="loading" @click="connectWallet">
        {{ loading ? 'Conectando...' : 'Conectar Carteira' }}
      </button>
    </template>

    <template v-else-if="!username">
      <p><strong>Carteira:</strong> {{ account }}</p>
      <p>Você precisa registrar um nome de usuário na Home antes de interagir com a vaquinha.</p>
      <RouterLink to="/">Ir para a Home</RouterLink>
    </template>

    <template v-else-if="!isValidAddress">
      <p class="msg-err">Endereço de crowdfunding inválido na URL: {{ campaignAddress }}</p>
    </template>

    <section v-else>
      <p class="user-bar">
        <strong>Usuário:</strong> {{ username }} | <strong>Saldo:</strong> {{ balance }}
      </p>

      <p v-if="loadingCampaign">Carregando dados do crowdfunding...</p>

      <template v-else-if="campaign">
        <div class="details-card">
          <div class="details-header">
            <h2>{{ campaign.description }}</h2>
            <span
              class="badge"
              :class="campaign.claimed ? 'badge-claimed' : campaign.active ? 'badge-active' : 'badge-inactive'"
            >
              {{ campaign.claimed ? 'Resgatada' : campaign.active ? 'Ativa' : 'Inativa' }}
            </span>
          </div>

          <p><strong>Endereço do contrato:</strong> <code>{{ campaign.address }}</code></p>
          <p><strong>Factory:</strong> <code>{{ campaign.factoryAddress }}</code></p>
          <p><strong>Criador (Owner):</strong> <code>{{ ownerDisplay }}</code></p>
          <p><strong>Arrecadado:</strong> {{ campaign.totalRaised }} / {{ campaign.meta }}</p>

          <div
            v-if="canDonate || canClaimFunds || canRefund || canActivate || canDeactivate"
            class="actions-bar"
          >
            <button
              v-if="canDonate"
              type="button"
              :disabled="txPending"
              @click="showDonateForm = !showDonateForm"
            >
              {{ showDonateForm ? 'Fechar formulário de doação' : 'Doar' }}
            </button>

            <button
              v-if="canClaimFunds"
              type="button"
              class="btn-claim"
              :disabled="txPending"
              @click="handleClaimFunds"
            >
              {{ txPending ? 'Processando...' : 'Claim Funds' }}
            </button>

            <button
              v-if="canRefund"
              type="button"
              class="btn-refund"
              :disabled="txPending"
              @click="handleRefunds"
            >
              {{ txPending ? 'Processando...' : 'Refunds' }}
            </button>

            <button
              v-if="canActivate"
              type="button"
              class="btn-activate"
              :disabled="txPending"
              @click="handleActivate"
            >
              {{ txPending ? 'Processando...' : 'Activate' }}
            </button>

            <button
              v-if="canDeactivate"
              type="button"
              class="btn-deactivate"
              :disabled="txPending"
              @click="handleDeactivate"
            >
              {{ txPending ? 'Processando...' : 'Deactivate' }}
            </button>
          </div>

          <form
            v-if="showDonateForm && canDonate"
            class="donate-form"
            @submit.prevent="handleDonate"
          >
            <label for="donate-amount">Quantidade a doar (seu saldo atual: {{ balance }})</label>
            <div class="donate-input-row">
              <input
                id="donate-amount"
                v-model="donateAmount"
                type="number"
                min="1"
                step="1"
                placeholder="Ex.: 50"
                :disabled="txPending"
              />
              <button type="submit" :disabled="txPending">
                {{ txPending ? 'Enviando...' : 'Confirmar Doação' }}
              </button>
            </div>
          </form>
        </div>

        <section class="donors-section">
          <h3>Doadores</h3>

          <p v-if="donorRows.length === 0">Nenhuma doação registrada até o momento.</p>

          <table v-else class="donors-table">
            <thead>
              <tr>
                <th>Usuário</th>
                <th>Carteira</th>
                <th>Valor Doado</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="donor in donorRows" :key="donor.address">
                <td>{{ donor.username }}</td>
                <td :title="donor.address">{{ formatShortAddress(donor.address) }}</td>
                <td>{{ donor.amount }}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </template>
    </section>

    <p v-if="statusMsg" :class="isError ? 'msg-err' : 'msg-ok'">
      {{ statusMsg }}
    </p>
  </main>
</template>

<style scoped>
.crowdfunding-view {
  max-width: 820px;
  margin: 2rem auto;
  padding: 0 1rem;
  font-family: sans-serif;
}

.nav-row {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1rem;
}

.user-bar {
  color: #374151;
}

.details-card {
  border: 1px solid #d1d5db;
  border-radius: 10px;
  padding: 1.25rem;
  background: #ffffff;
  margin-bottom: 1.5rem;
}

.details-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  margin-bottom: 0.75rem;
}

.details-header h2 {
  margin: 0;
}

.badge {
  font-size: 0.8rem;
  font-weight: 600;
  padding: 0.25rem 0.65rem;
  border-radius: 999px;
}

.badge-active {
  background: #dcfce7;
  color: #166534;
}

.badge-inactive {
  background: #fee2e2;
  color: #991b1b;
}

.badge-claimed {
  background: #e0e7ff;
  color: #3730a3;
}

.actions-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-top: 1rem;
}

.actions-bar button {
  padding: 0.55rem 1rem;
  cursor: pointer;
}

.btn-claim {
  background: #16a34a;
  color: #ffffff;
  border: none;
  border-radius: 6px;
}

.btn-refund {
  background: #dc2626;
  color: #ffffff;
  border: none;
  border-radius: 6px;
}

.btn-activate {
  background: #2563eb;
  color: #ffffff;
  border: none;
  border-radius: 6px;
}

.btn-deactivate {
  background: #4b5563;
  color: #ffffff;
  border: none;
  border-radius: 6px;
}

.donate-form {
  margin-top: 1rem;
  padding-top: 1rem;
  border-top: 1px solid #e5e7eb;
  display: grid;
  gap: 0.5rem;
}

.donate-input-row {
  display: flex;
  gap: 0.5rem;
}

.donate-input-row input {
  padding: 0.5rem;
  flex: 1;
}

.donate-input-row button {
  padding: 0.5rem 1rem;
  cursor: pointer;
}

.donors-section h3 {
  margin-top: 0;
}

.donors-table {
  width: 100%;
  border-collapse: collapse;
  background: #ffffff;
}

.donors-table th,
.donors-table td {
  border: 1px solid #d1d5db;
  padding: 0.6rem 0.75rem;
  text-align: left;
}

.donors-table th {
  background: #f3f4f6;
}

.msg-err {
  color: #b91c1c;
}

.msg-ok {
  color: #15803d;
}
</style>