<script setup>
import { useRouter } from 'vue-router'

const props = defineProps({
  campaign: {
    type: Object,
    required: true,
  },
})

const router = useRouter()

function formatShortAddress(addr) {
  if (!addr || addr.length < 10) return addr || ''
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`
}

function goToDetails() {
  router.push(`/crowdfunding/${props.campaign.address}`)
}
</script>

<template>
  <article class="crowdfunding-card">
    <div class="card-header">
      <span
        class="badge"
        :class="campaign.claimed ? 'badge-claimed' : campaign.active ? 'badge-active' : 'badge-inactive'"
      >
        {{ campaign.claimed ? 'Resgatada' : campaign.active ? 'Ativa' : 'Inativa' }}
      </span>
      <span class="address-tag" :title="campaign.address">
        {{ formatShortAddress(campaign.address) }}
      </span>
    </div>

    <h3 class="description">{{ campaign.description }}</h3>

    <div class="metrics">
      <p><strong>Arrecadado:</strong> {{ campaign.totalRaised }} / {{ campaign.meta }}</p>
      <p>
        <strong>Criador:</strong>
        <span :title="campaign.owner">{{ formatShortAddress(campaign.owner) }}</span>
      </p>
    </div>

    <div class="card-footer">
      <button type="button" class="btn-details" @click="goToDetails">
        Ver detalhes
      </button>
      <slot name="actions" :campaign="campaign" />
    </div>
  </article>
</template>

<style scoped>
.crowdfunding-card {
  border: 1px solid #d1d5db;
  border-radius: 10px;
  padding: 1rem;
  background: #ffffff;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
}

.badge {
  font-size: 0.8rem;
  font-weight: 600;
  padding: 0.2rem 0.6rem;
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

.address-tag {
  font-family: monospace;
  font-size: 0.85rem;
  color: #4b5563;
}

.description {
  margin: 0;
  font-size: 1.05rem;
  color: #111827;
}

.metrics {
  font-size: 0.92rem;
  color: #374151;
  display: grid;
  gap: 0.25rem;
}

.metrics p {
  margin: 0;
}

.card-footer {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 0.25rem;
}

.btn-details {
  padding: 0.45rem 0.85rem;
  cursor: pointer;
}
</style>