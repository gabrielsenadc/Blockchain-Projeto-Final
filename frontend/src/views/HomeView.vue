<script setup>
import { onMounted, ref, watch } from 'vue'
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

function goToMyCrowdfundings() {
  router.push('/my-crowdfundings')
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

    crowdfundings.value = items.filter((item) => Boolean(item.active))
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    loadingList.value = false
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
    if (!acc || !name || !name.trim()) {
      crowdfundings.value = []
      return
    }
    await loadCrowdfundings()
  },
  { immediate: true }
)

onMounted(async () => {
  if (account.value && username.value) {
    await loadCrowdfundings()
  }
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