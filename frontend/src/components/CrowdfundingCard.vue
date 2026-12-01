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

const creatorName = computed(() => {
  const rawName =
    props.campaign?.creatorUsername ||
    props.campaign?.username ||
    props.campaign?.creatorName ||
    ''
  const trimmed = String(rawName).trim()
  if (trimmed) return trimmed
  return props.campaign?.owner ? formatShortAddress(props.campaign.owner) : 'Anônimo'
})

const ownerAddress = computed(() => props.campaign?.owner || '')
</script>

<template>
  <article class="crowdfunding-card">
    <div class="card-header">
      <h3 class="card-title">{{ campaign.description }}</h3>
      <span class="badge" :class="statusClass">{{ statusLabel }}</span>
    </div>

    <div class="meta-grid">
      <div class="meta-item">
        <span class="meta-label">Criador</span>
        <strong class="meta-value">{{ creatorName }}</strong>
      </div>
      <div v-if="ownerAddress" class="meta-item">
        <span class="meta-label">Owner Address</span>
        <code class="meta-code" :title="ownerAddress">{{ formatShortAddress(ownerAddress) }}</code>
      </div>
    </div>

    <div class="progress-block">
      <div class="progress-info">
        <span><strong>Arrecadado:</strong> {{ campaign.totalRaised }} / {{ campaign.meta }}</span>
        <span class="progress-pct">{{ progressPercent }}%</span>
      </div>
      <div class="progress-bar" aria-hidden="true">
        <div class="progress-fill" :style="{ width: `${progressPercent}%` }" />
      </div>
    </div>

    <div class="card-footer">
      <span class="card-address" :title="campaign.address">
        Contrato: <code>{{ formatShortAddress(campaign.address) }}</code>
      </span>
      <RouterLink :to="`/crowdfunding/${campaign.address}`" class="btn-details">
        Ver detalhes →
      </RouterLink>
    </div>
  </article>
</template>

<style scoped>
.crowdfunding-card {
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  padding: 1.25rem 1.35rem;
  background: #ffffff;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.04);
  display: grid;
  gap: 0.95rem;
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}

.crowdfunding-card:hover {
  transform: translateY(-2px);
  border-color: #cbd5e1;
  box-shadow: 0 10px 22px rgba(15, 23, 42, 0.07);
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.85rem;
}

.card-title {
  margin: 0;
  font-size: 1.12rem;
  font-weight: 700;
  color: #0f172a;
  line-height: 1.35;
}

.badge {
  font-size: 0.75rem;
  font-weight: 700;
  padding: 0.3rem 0.7rem;
  border-radius: 999px;
  white-space: nowrap;
  letter-spacing: 0.01em;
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

.meta-grid {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem 1.25rem;
  flex-wrap: wrap;
  padding: 0.65rem 0.8rem;
  border-radius: 10px;
  background: #f8fafc;
  border: 1px solid #f1f5f9;
}

.meta-item {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  min-width: 0;
}

.meta-label {
  font-size: 0.8rem;
  color: #64748b;
  font-weight: 600;
}

.meta-value {
  font-size: 0.88rem;
  color: #0f172a;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta-code {
  font-size: 0.82rem;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  padding: 0.14rem 0.42rem;
  border-radius: 6px;
  color: #334155;
}

.progress-block {
  display: grid;
  gap: 0.45rem;
}

.progress-info {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.92rem;
  color: #334155;
}

.progress-pct {
  font-weight: 700;
  color: #2563eb;
}

.progress-bar {
  width: 100%;
  height: 9px;
  background: #eef2f6;
  border-radius: 999px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #2563eb, #3b82f6);
  border-radius: 999px;
  transition: width 0.3s ease;
}

.card-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  padding-top: 0.65rem;
  border-top: 1px solid #f1f5f9;
  flex-wrap: wrap;
}

.card-address {
  font-size: 0.85rem;
  color: #64748b;
}

.card-address code {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  padding: 0.15rem 0.4rem;
  border-radius: 6px;
  color: #334155;
}

.btn-details {
  display: inline-flex;
  align-items: center;
  padding: 0.48rem 0.9rem;
  border-radius: 8px;
  background: #0f172a;
  color: #ffffff;
  text-decoration: none;
  font-size: 0.88rem;
  font-weight: 600;
  transition: background 0.18s ease;
}

.btn-details:hover {
  background: #2563eb;
}
</style>