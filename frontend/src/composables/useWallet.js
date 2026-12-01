import { ref } from 'vue'
import { ethers } from 'ethers'
import deployedAddress from '../contracts/contract-address.json'
import FactoryArtifact from '../contracts/Factory.json'

export const FACTORY_ADDRESS = deployedAddress?.Factory || '0x1AfAE93b78CB910Be5a04caD9bc54359E42161cf'

export const FACTORY_ABI = FactoryArtifact.abi

export const SEPOLIA_CHAIN_ID = 11155111
export const SEPOLIA_CHAIN_ID_HEX = '0xaa36a7'
export const SEPOLIA_RPC_URL = 'https://ethereum-sepolia-rpc.publicnode.com'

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

async function ensureSepoliaNetwork(targetProvider) {
  const ethereum = window.ethereum
  if (!ethereum) {
    throw new Error('Carteira (como MetaMask) não encontrada no navegador.')
  }

  const activeProvider = targetProvider || new ethers.providers.Web3Provider(ethereum)
  const network = await activeProvider.getNetwork()
  if (network.chainId === SEPOLIA_CHAIN_ID) {
    return true
  }

  try {
    await ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: SEPOLIA_CHAIN_ID_HEX }],
    })
    return true
  } catch (switchError) {
    // Código 4902: a rede Sepolia ainda não está adicionada na carteira
    if (switchError?.code === 4902) {
      await ethereum.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: SEPOLIA_CHAIN_ID_HEX,
            chainName: 'Sepolia',
            nativeCurrency: {
              name: 'Sepolia ETH',
              symbol: 'ETH',
              decimals: 18,
            },
            rpcUrls: [SEPOLIA_RPC_URL],
            blockExplorerUrls: ['https://sepolia.etherscan.io'],
          },
        ],
      })
      return true
    }

    throw switchError
  }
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

    await ensureSepoliaNetwork(tempProvider)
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
      const network = await tempProvider.getNetwork()
      if (network.chainId !== SEPOLIA_CHAIN_ID) return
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