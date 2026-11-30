<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'

const props = defineProps({
  campaign: {
    type: Object,
    required: true,
  },
})

const progressPercent = computed(() => {
  const raised = Number(props.campaign?.totalRaised || 0)
  const meta = Number(props.campaign?.meta || 0)
  if (!Number.isFinite(raised) || !Number.isFinite(meta) || meta <= 0) return 0
  return Math.min(100, Math.round((raised / meta) * 100))
})

const statusLabel = computed(() => {
  if (props.campaign?.claimed) return 'Resgatada'
  if (props.campaign?.active) return 'Ativa'
  return 'Inativa'
})

const statusClass = computed(() => {
  if (props.campaign?.claimed) return 'badge-claimed'
  if (props.campaign?.active) return 'badge-active'
  return 'badge-inactive'
})

function formatShortAddress(addr) {
  if (!addr || addr.length < 10) return addr || ''
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`
}
</script>

<template>
  <article class="crowdfunding-card">
    <div class="card-header">
      <h3 class="card-title">{{ campaign.description }}</h3>
      <span class="badge" :class="statusClass">{{ statusLabel }}</span>
    </div>

    <p class="card-meta-line">
      <strong>Arrecadado:</strong> {{ campaign.totalRaised }} / {{ campaign.meta }}
      ({{ progressPercent }}%)
    </p>

    <div class="progress-bar" aria-hidden="true">
      <div class="progress-fill" :style="{ width: `${progressPercent}%` }" />
    </div>

    <p class="card-address">
      <strong>Contrato:</strong>
      <code :title="campaign.address">{{ formatShortAddress(campaign.address) }}</code>
    </p>

    <div class="card-footer">
      <RouterLink :to="`/crowdfunding/${campaign.address}`" class="btn-details">
        Ver detalhes
      </RouterLink>
    </div>
  </article>
</template>

<style scoped>
.crowdfunding-card {
  border: 1px solid #d1d5db;
  border-radius: 10px;
  padding: 1rem 1.25rem;
  background: #ffffff;
  display: grid;
  gap: 0.65rem;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.75rem;
}

.card-title {
  margin: 0;
  font-size: 1.1rem;
}

.badge {
  font-size: 0.75rem;
  font-weight: 600;
  padding: 0.25rem 0.6rem;
  border-radius: 999px;
  white-space: nowrap;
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

.card-meta-line {
  margin: 0;
  color: #1f2937;
}

.progress-bar {
  width: 100%;
  height: 8px;
  background: #e5e7eb;
  border-radius: 999px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: #2563eb;
  transition: width 0.25s ease;
}

.card-address {
  margin: 0;
  font-size: 0.9rem;
  color: #4b5563;
}

.card-footer {
  display: flex;
  justify-content: flex-end;
  margin-top: 0.25rem;
}

.btn-details {
  display: inline-block;
  padding: 0.45rem 0.85rem;
  border-radius: 6px;
  background: #111827;
  color: #ffffff;
  text-decoration: none;
  font-size: 0.9rem;
}

.btn-details:hover {
  background: #374151;
}
</style>