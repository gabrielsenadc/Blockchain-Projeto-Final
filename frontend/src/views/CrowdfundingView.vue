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
  'function getDonorsCount() view returns (uint256)',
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

const progressPercent = computed(() => {
  const raised = Number(campaign.value?.totalRaised || 0)
  const meta = Number(campaign.value?.meta || 0)
  if (!Number.isFinite(raised) || !Number.isFinite(meta) || meta <= 0) return 0
  return Math.min(100, Math.round((raised / meta) * 100))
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
  const countBN = await clone.getDonorsCount()
  const count = countBN.toNumber()

  if (count <= 0) {
    return []
  }

  const addresses = await Promise.all(
    Array.from({ length: count }, (_, index) => clone.donors(index))
  )

  return Promise.all(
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
    <nav class="nav-row">
      <RouterLink to="/" class="nav-link">← Voltar para Home</RouterLink>
      <RouterLink v-if="account && username" to="/my-crowdfundings" class="nav-link">
        Meus Crowdfundings
      </RouterLink>
    </nav>

    <div v-if="!account" class="empty-panel">
      <p class="empty-text">Conecte sua carteira para visualizar e interagir com esta vaquinha.</p>
      <button type="button" class="btn-primary" :disabled="loading" @click="connectWallet">
        {{ loading ? 'Conectando...' : 'Conectar Carteira' }}
      </button>
    </div>

    <div v-else-if="!username" class="empty-panel">
      <p class="meta-item"><strong>Carteira:</strong> <code>{{ account }}</code></p>
      <p class="empty-text">
        Você precisa registrar um nome de usuário na Home antes de interagir com a vaquinha.
      </p>
      <RouterLink to="/" class="btn-primary btn-link-inline">Ir para a Home</RouterLink>
    </div>

    <div v-else-if="!isValidAddress" class="empty-panel">
      <p class="msg-err">Endereço de crowdfunding inválido na URL: <code>{{ campaignAddress }}</code></p>
    </div>

    <section v-else>
      <div class="user-banner">
        <span><strong>Usuário:</strong> {{ username }}</span>
        <span class="divider">•</span>
        <span><strong>Saldo:</strong> {{ balance }}</span>
      </div>

      <p v-if="loadingCampaign" class="empty-text">Carregando dados do crowdfunding...</p>

      <template v-else-if="campaign">
        <article class="details-card">
          <div class="details-header">
            <h2 class="campaign-title">{{ campaign.description }}</h2>
            <span
              class="badge"
              :class="
                campaign.claimed
                  ? 'badge-claimed'
                  : campaign.active
                    ? 'badge-active'
                    : 'badge-inactive'
              "
            >
              {{ campaign.claimed ? 'Resgatada' : campaign.active ? 'Ativa' : 'Inativa' }}
            </span>
          </div>

          <div class="progress-section">
            <div class="progress-row">
              <span><strong>Arrecadado:</strong> {{ campaign.totalRaised }} / {{ campaign.meta }}</span>
              <span class="progress-pct">{{ progressPercent }}%</span>
            </div>
            <div class="progress-bar" aria-hidden="true">
              <div class="progress-fill" :style="{ width: `${progressPercent}%` }" />
            </div>
          </div>

          <dl class="meta-list">
            <div class="meta-row">
              <dt>Criador (Owner)</dt>
              <dd><code>{{ ownerDisplay }}</code></dd>
            </div>
            <div class="meta-row">
              <dt>Contrato da Vaquinha</dt>
              <dd><code>{{ campaign.address }}</code></dd>
            </div>
            <div class="meta-row">
              <dt>Factory</dt>
              <dd><code>{{ campaign.factoryAddress }}</code></dd>
            </div>
          </dl>

          <div
            v-if="canDonate || canClaimFunds || canRefund || canActivate || canDeactivate"
            class="actions-bar"
          >
            <button
              v-if="canDonate"
              type="button"
              class="btn-primary"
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
            <label for="donate-amount" class="donate-label">
              Quantidade a doar (seu saldo atual: <strong>{{ balance }}</strong>)
            </label>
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
              <button type="submit" class="btn-primary" :disabled="txPending">
                {{ txPending ? 'Enviando...' : 'Confirmar Doação' }}
              </button>
            </div>
          </form>
        </article>

        <section class="donors-section">
          <h3>Doadores</h3>

          <p v-if="donorRows.length === 0" class="empty-text">
            Nenhuma doação registrada até o momento.
          </p>

          <div v-else class="table-wrapper">
            <table class="donors-table">
              <thead>
                <tr>
                  <th>Usuário</th>
                  <th>Carteira</th>
                  <th>Valor Doado</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="donor in donorRows" :key="donor.address">
                  <td><strong>{{ donor.username }}</strong></td>
                  <td :title="donor.address">
                    <code>{{ formatShortAddress(donor.address) }}</code>
                  </td>
                  <td>{{ donor.amount }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>
    </section>

    <p v-if="statusMsg" :class="['status-banner', isError ? 'msg-err' : 'msg-ok']">
      {{ statusMsg }}
    </p>
  </main>
</template>

<style scoped>
.crowdfunding-view {
  max-width: 840px;
  margin: 2rem auto;
  padding: 0 1.25rem 3rem;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  color: #0f172a;
}

.nav-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  margin-bottom: 1.25rem;
  flex-wrap: wrap;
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

.user-banner {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  color: #334155;
  padding: 0.5rem 0.9rem;
  border-radius: 999px;
  font-size: 0.9rem;
  margin-bottom: 1.25rem;
  flex-wrap: wrap;
}

.divider {
  color: #94a3b8;
}

.empty-panel {
  border: 1px solid #e2e8f0;
  background: #ffffff;
  border-radius: 14px;
  padding: 1.75rem;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.04);
}

.empty-text {
  color: #475569;
  margin: 0 0 1rem;
}

.details-card {
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  padding: 1.5rem;
  background: #ffffff;
  box-shadow: 0 6px 20px rgba(15, 23, 42, 0.05);
  margin-bottom: 1.75rem;
}

.details-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  margin-bottom: 1.15rem;
}

.campaign-title {
  margin: 0;
  font-size: 1.45rem;
  font-weight: 700;
  line-height: 1.3;
  color: #0f172a;
}

.badge {
  font-size: 0.78rem;
  font-weight: 700;
  padding: 0.32rem 0.75rem;
  border-radius: 999px;
  white-space: nowrap;
}

.badge-active {
  background: #dcfce7;
  color: #15803d;
}

.badge-inactive {
  background: #fee2e2;
  color: #b91c1c;
}

.badge-claimed {
  background: #e0e7ff;
  color: #3730a3;
}

.progress-section {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 0.9rem 1rem;
  margin-bottom: 1.25rem;
}

.progress-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.95rem;
  margin-bottom: 0.5rem;
}

.progress-pct {
  font-weight: 700;
  color: #2563eb;
}

.progress-bar {
  width: 100%;
  height: 10px;
  background: #e2e8f0;
  border-radius: 999px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #2563eb, #3b82f6);
  border-radius: 999px;
  transition: width 0.3s ease;
}

.meta-list {
  margin: 0;
  display: grid;
  gap: 0.65rem;
}

.meta-row {
  display: grid;
  grid-template-columns: 165px 1fr;
  gap: 0.5rem 1rem;
  align-items: center;
  padding: 0.45rem 0;
  border-bottom: 1px solid #f1f5f9;
  font-size: 0.92rem;
}

.meta-row dt {
  color: #64748b;
  font-weight: 600;
}

.meta-row dd {
  margin: 0;
  overflow-wrap: anywhere;
}

code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.85em;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  padding: 0.14rem 0.42rem;
  border-radius: 6px;
  color: #1e293b;
}

.actions-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-top: 1.35rem;
  padding-top: 1.15rem;
  border-top: 1px solid #e2e8f0;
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

.btn-link-inline {
  display: inline-block;
  text-decoration: none;
}

.btn-claim {
  background: #16a34a;
  color: #ffffff;
}

.btn-claim:hover:not(:disabled) {
  background: #15803d;
}

.btn-refund {
  background: #dc2626;
  color: #ffffff;
}

.btn-refund:hover:not(:disabled) {
  background: #b91c1c;
}

.btn-activate {
  background: #0284c7;
  color: #ffffff;
}

.btn-activate:hover:not(:disabled) {
  background: #0369a1;
}

.btn-deactivate {
  background: #475569;
  color: #ffffff;
}

.btn-deactivate:hover:not(:disabled) {
  background: #334155;
}

.donate-form {
  margin-top: 1.15rem;
  padding: 1rem;
  border-radius: 12px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  display: grid;
  gap: 0.6rem;
}

.donate-label {
  font-size: 0.9rem;
  color: #334155;
}

.donate-input-row {
  display: flex;
  gap: 0.65rem;
}

.donate-input-row input {
  flex: 1;
  padding: 0.58rem 0.75rem;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  font-size: 0.95rem;
  color: #0f172a;
}

.donate-input-row input:focus {
  outline: none;
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14);
}

.donors-section h3 {
  margin: 0 0 0.85rem;
  font-size: 1.15rem;
  color: #0f172a;
}

.table-wrapper {
  overflow-x: auto;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.04);
}

.donors-table {
  width: 100%;
  border-collapse: collapse;
}

.donors-table th,
.donors-table td {
  padding: 0.75rem 0.95rem;
  text-align: left;
  border-bottom: 1px solid #f1f5f9;
  font-size: 0.92rem;
}

.donors-table tbody tr:last-child td {
  border-bottom: none;
}

.donors-table th {
  background: #f8fafc;
  color: #475569;
  font-size: 0.82rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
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
  .meta-row {
    grid-template-columns: 1fr;
  }

  .donate-input-row {
    flex-direction: column;
  }
}
</style>