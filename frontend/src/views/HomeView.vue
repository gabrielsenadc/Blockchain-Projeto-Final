<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ethers } from 'ethers'

// Substitua pelo endereço do Factory implantado na sua rede/testnet
const FACTORY_ADDRESS = '0xSEU_ENDERECO_DO_FACTORY_AQUI'

const FACTORY_ABI = [
  'function usernames(address) view returns (string)',
  'function balances(address) view returns (uint256)',
  'function getCrowdfundingCount() view returns (uint256)',
  'function crowdfundingContracts(uint256) view returns (address)',
  'function register(string memory username)',
]

const CROWDFUNDING_ABI = [
  'function owner() view returns (address)',
  'function description() view returns (string)',
  'function meta() view returns (uint256)',
  'function totalRaised() view returns (uint256)',
  'function active() view returns (bool)',
]

interface CrowdfundingItem {
  address: string
  owner: string
  description: string
  meta: string
  totalRaised: string
  active: boolean
}

const account = ref<string>('')
const username = ref<string>('')
const usernameInput = ref<string>('')
const crowdfundings = ref<CrowdfundingItem[]>([])

const loading = ref<boolean>(false)
const loadingList = ref<boolean>(false)
const statusMsg = ref<string>('')
const isError = ref<boolean>(false)

let provider: ethers.providers.Web3Provider | null = null
let factoryContract: ethers.Contract | null = null

function setStatus(message: string, error = false) {
  statusMsg.value = message
  isError.value = error
}

function getErrMsg(err: unknown): string {
  const e = err as {
    code?: number | string
    reason?: string
    error?: { message?: string }
    message?: string
  }
  if (e?.code === 4001 || e?.code === 'ACTION_REJECTED') {
    return 'Transação cancelada na carteira.'
  }
  return e?.reason || e?.error?.message || e?.message || 'Erro inesperado na transação.'
}

async function loadCrowdfundings() {
  if (!provider || !factoryContract) return
  loadingList.value = true

  try {
    const countBN: ethers.BigNumber = await factoryContract.getCrowdfundingCount()
    const count = countBN.toNumber()

    if (count <= 0) {
      crowdfundings.value = []
      return
    }

    const addresses = await Promise.all(
      Array.from({ length: count }, (_, index) =>
        factoryContract!.crowdfundingContracts(index) as Promise<string>
      )
    )

    const items = await Promise.all(
      addresses.map(async (cloneAddress) => {
        const clone = new ethers.Contract(cloneAddress, CROWDFUNDING_ABI, provider!)
        const [owner, description, meta, totalRaised, active] = await Promise.all([
          clone.owner(),
          clone.description(),
          clone.meta(),
          clone.totalRaised(),
          clone.active(),
        ])

        return {
          address: cloneAddress,
          owner,
          description,
          meta: meta.toString(),
          totalRaised: totalRaised.toString(),
          active,
        }
      })
    )

    crowdfundings.value = items
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    loadingList.value = false
  }
}

async function checkUserAndLoadData() {
  if (!account.value || !factoryContract) return
  loading.value = true
  setStatus('')

  try {
    const registeredName: string = await factoryContract.usernames(account.value)
    username.value = registeredName

    if (registeredName && registeredName.trim().length > 0) {
      await loadCrowdfundings()
    } else {
      crowdfundings.value = []
    }
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    loading.value = false
  }
}

async function connectWallet() {
  const ethereum = (window as unknown as { ethereum?: unknown }).ethereum
  if (!ethereum) {
    setStatus('Carteira (como MetaMask) não encontrada no navegador.', true)
    return
  }

  loading.value = true
  setStatus('')

  try {
    provider = new ethers.providers.Web3Provider(ethereum as never)
    const accounts: string[] = await provider.send('eth_requestAccounts', [])
    if (!accounts.length) {
      setStatus('Nenhuma conta selecionada na carteira.', true)
      return
    }

    const signer = provider.getSigner(accounts[0])
    account.value = await signer.getAddress()
    factoryContract = new ethers.Contract(FACTORY_ADDRESS, FACTORY_ABI, signer)

    await checkUserAndLoadData()
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    loading.value = false
  }
}

async function handleRegister() {
  if (!factoryContract) return
  const cleanName = usernameInput.value.trim()
  if (!cleanName) {
    setStatus('Digite um nome de usuário.', true)
    return
  }

  loading.value = true
  setStatus('')

  try {
    setStatus('Confirme o cadastro na carteira...')
    const tx = await factoryContract.register(cleanName)
    setStatus('Registrando usuário na blockchain...')
    await tx.wait()

    usernameInput.value = ''
    setStatus('Usuário registrado com sucesso!')
    await checkUserAndLoadData()
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    loading.value = false
  }
}

function handleAccountsChanged(accounts: string[]) {
  if (!accounts.length) {
    account.value = ''
    username.value = ''
    crowdfundings.value = []
    factoryContract = null
    return
  }
  account.value = accounts[0]
  if (provider) {
    const signer = provider.getSigner(accounts[0])
    factoryContract = new ethers.Contract(FACTORY_ADDRESS, FACTORY_ABI, signer)
    checkUserAndLoadData()
  }
}

onMounted(() => {
  const ethereum = (window as unknown as {
    ethereum?: {
      on?: (event: string, cb: (accs: string[]) => void) => void
      removeListener?: (event: string, cb: (accs: string[]) => void) => void
    }
  }).ethereum
  ethereum?.on?.('accountsChanged', handleAccountsChanged)
})

onBeforeUnmount(() => {
  const ethereum = (window as unknown as {
    ethereum?: {
      removeListener?: (event: string, cb: (accs: string[]) => void) => void
    }
  }).ethereum
  ethereum?.removeListener?.('accountsChanged', handleAccountsChanged)
})
</script>

<template>
  <main class="home-view">
    <!-- Antes de conectar: mostra apenas o botão de conectar -->
    <template v-if="!account">
      <button type="button" :disabled="loading" @click="connectWallet">
        {{ loading ? 'Conectando...' : 'Conectar Carteira' }}
      </button>
    </template>

    <!-- Após conectar a carteira -->
    <template v-else>
      <p><strong>Carteira:</strong> {{ account }}</p>

      <p v-if="loading && !username">Verificando cadastro...</p>

      <!-- Se não tiver nome de usuário na tabela usernames -->
      <form v-else-if="!username" @submit.prevent="handleRegister">
        <label for="username-input">Nome de usuário</label>
        <input
          id="username-input"
          v-model="usernameInput"
          type="text"
          placeholder="Digite seu nome de usuário"
          :disabled="loading"
        />
        <button type="submit" :disabled="loading">
          {{ loading ? 'Registrando...' : 'Registrar' }}
        </button>
      </form>

      <!-- Usuário já registrado: mostra a lista de crowdfundings -->
      <section v-else>
        <p><strong>Usuário:</strong> {{ username }}</p>

        <h2>Crowdfundings existentes</h2>

        <p v-if="loadingList">Carregando vaquinhas...</p>
        <p v-else-if="crowdfundings.length === 0">Nenhum crowdfunding criado até o momento.</p>

        <ul v-else class="campaign-list">
          <li v-for="item in crowdfundings" :key="item.address" class="campaign-card">
            <p><strong>Descrição:</strong> {{ item.description }}</p>
            <p><strong>Endereço:</strong> {{ item.address }}</p>
            <p><strong>Criador:</strong> {{ item.owner }}</p>
            <p><strong>Arrecadado:</strong> {{ item.totalRaised }} / {{ item.meta }}</p>
            <p><strong>Status:</strong> {{ item.active ? 'Ativa' : 'Inativa' }}</p>
          </li>
        </ul>
      </section>
    </template>

    <p v-if="statusMsg" :class="isError ? 'msg-err' : 'msg-ok'">
      {{ statusMsg }}
    </p>
  </main>
</template>

<style scoped>
.home-view {
  max-width: 720px;
  margin: 2rem auto;
  padding: 0 1rem;
  font-family: sans-serif;
}

.campaign-list {
  list-style: none;
  padding: 0;
  display: grid;
  gap: 1rem;
}

.campaign-card {
  border: 1px solid #ccc;
  border-radius: 8px;
  padding: 1rem;
}

.msg-err {
  color: #b91c1c;
}

.msg-ok {
  color: #15803d;
}
</style>