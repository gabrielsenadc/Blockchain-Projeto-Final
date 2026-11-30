import { ref } from 'vue'
import { ethers } from 'ethers'

// Substitua pelo endereço do Factory implantado na sua rede/testnet
export const FACTORY_ADDRESS = '0x5FbDB2315678afecb367f032d93F642f64180aa3'

export const FACTORY_ABI = [
  'function usernames(address) view returns (string)',
  'function balances(address) view returns (uint256)',
  'function getCrowdfundingCount() view returns (uint256)',
  'function crowdfundingContracts(uint256) view returns (address)',
  'function register(string memory username)',
  'function importToken(uint256 amount)',
  'function createCrowdfunding(string memory description, uint256 meta)',
  'function donate(uint256 amount, address crowdfunding)',
  'function refunds(address crowdfunding)',
  'function claimFunds(address crowdfunding)',
  'event TokenImported(address indexed user, uint256 amount, uint256 newBalance)',
  'event CrowdfundingCreated(address indexed crowdfunding, address indexed owner, string description, uint256 meta)',
]

// Estado reativo compartilhado entre todas as páginas/rotas
const account = ref('')
const username = ref('')
const balance = ref('0')
const loading = ref(false)
const statusMsg = ref('')
const isError = ref(false)

let provider = null
let signer = null
let factoryContract = null
let listenersBound = false

function setStatus(message, error = false) {
  statusMsg.value = message
  isError.value = error
}

function getErrMsg(err) {
  if (err?.code === 4001 || err?.code === 'ACTION_REJECTED') {
    return 'Transação cancelada na carteira.'
  }
  return err?.reason || err?.error?.message || err?.message || 'Erro inesperado.'
}

async function refreshUserInfo() {
  if (!account.value || !factoryContract) return

  const [registeredName, balBN] = await Promise.all([
    factoryContract.usernames(account.value),
    factoryContract.balances(account.value),
  ])

  username.value = registeredName
  balance.value = balBN.toString()
}

async function setupWithAddress(acc) {
  const ethereum = window.ethereum
  if (!ethereum) return

  provider = new ethers.providers.Web3Provider(ethereum)
  signer = provider.getSigner(acc)
  account.value = await signer.getAddress()
  factoryContract = new ethers.Contract(FACTORY_ADDRESS, FACTORY_ABI, signer)

  await refreshUserInfo()
}

function resetWalletState() {
  account.value = ''
  username.value = ''
  balance.value = '0'
  provider = null
  signer = null
  factoryContract = null
}

function bindEvents() {
  if (listenersBound) return
  const ethereum = window.ethereum
  if (!ethereum?.on) return
  listenersBound = true

  ethereum.on('accountsChanged', async (accounts) => {
    if (!accounts || !accounts.length) {
      resetWalletState()
      return
    }
    loading.value = true
    try {
      await setupWithAddress(accounts[0])
    } catch (err) {
      setStatus(getErrMsg(err), true)
    } finally {
      loading.value = false
    }
  })

  ethereum.on('chainChanged', () => {
    window.location.reload()
  })
}

async function connectWallet() {
  const ethereum = window.ethereum
  if (!ethereum) {
    setStatus('Carteira (como MetaMask) não encontrada no navegador.', true)
    return
  }

  loading.value = true
  setStatus('')

  try {
    const tempProvider = new ethers.providers.Web3Provider(ethereum)
    const accounts = await tempProvider.send('eth_requestAccounts', [])
    if (!accounts.length) {
      setStatus('Nenhuma conta selecionada na carteira.', true)
      return
    }

    await setupWithAddress(accounts[0])
    bindEvents()
  } catch (err) {
    setStatus(getErrMsg(err), true)
  } finally {
    loading.value = false
  }
}

async function trySilentReconnect() {
  if (account.value) return
  const ethereum = window.ethereum
  if (!ethereum) return

  try {
    const tempProvider = new ethers.providers.Web3Provider(ethereum)
    const accounts = await tempProvider.listAccounts()
    if (accounts.length > 0) {
      await setupWithAddress(accounts[0])
      bindEvents()
    }
  } catch {
    // Falha silenciosa caso ainda não esteja autorizado
  }
}

export function useWallet() {
  return {
    account,
    username,
    balance,
    loading,
    statusMsg,
    isError,
    getProvider: () => provider,
    getSigner: () => signer,
    getFactory: () => factoryContract,
    setStatus,
    getErrMsg,
    connectWallet,
    trySilentReconnect,
    refreshUserInfo,
  }
}