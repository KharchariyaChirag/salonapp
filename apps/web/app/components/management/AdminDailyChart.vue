<script setup lang="ts">
import type { AdminDailyReportDto } from '@salonlive/shared';

const props = defineProps<{
  series: AdminDailyReportDto['dailySeries'];
}>();

const chartEl = ref<HTMLElement | null>(null);
let chartInstance: { setOption: (opt: unknown) => void; resize: () => void; dispose: () => void } | null =
  null;

function buildOption() {
  return {
    tooltip: { trigger: 'axis' },
    legend: {
      data: ['Service Value (₹)', 'Staff Earnings (₹)'],
      bottom: 0,
    },
    grid: { top: 18, left: 48, right: 16, bottom: 40 },
    xAxis: {
      type: 'category',
      data: props.series.map((d) => d.date.slice(5)),
    },
    yAxis: {
      type: 'value',
      axisLabel: {
        formatter: (v: number) => `₹${v}`,
      },
    },
    series: [
      {
        name: 'Service Value (₹)',
        type: 'bar',
        barMaxWidth: 24,
        itemStyle: { color: '#203D32', borderRadius: [6, 6, 0, 0] },
        data: props.series.map((d) => Math.round(d.totalRevenuePaise / 100)),
      },
      {
        name: 'Staff Earnings (₹)',
        type: 'bar',
        barMaxWidth: 24,
        itemStyle: { color: '#C59B43', borderRadius: [6, 6, 0, 0] },
        data: props.series.map((d) => Math.round(d.totalEarningPaise / 100)),
      },
    ],
  };
}

function onResize() {
  chartInstance?.resize();
}

onMounted(async () => {
  if (!chartEl.value) return;
  // Lazy-load Apache ECharts exclusively on admin dashboard client
  const echarts = await import('echarts');
  chartInstance = echarts.init(chartEl.value);
  chartInstance.setOption(buildOption());
  window.addEventListener('resize', onResize);
});

watch(
  () => props.series,
  () => {
    chartInstance?.setOption(buildOption());
  },
  { deep: true },
);

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize);
  chartInstance?.dispose();
  chartInstance = null;
});
</script>

<template>
  <div ref="chartEl" class="h-64 w-full" aria-label="7-day service value and staff earnings chart" />
</template>
