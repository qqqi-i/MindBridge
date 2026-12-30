<script setup>
defineProps({ row: {type:Object, required:true}, expanded:Boolean })
</script>

<template>
  <details class="evidence" :open="expanded">
    <summary>检索结果<span>{{ row.sources == null ? '未记录' : row.sources+' 条片段' }}</span></summary>
    <p v-if="!row.evidence">本轮缺少有效的片段列表，无法判断是否返回片段。</p>
    <p v-else-if="!row.evidence.length">本轮没有返回知识片段。仅凭空列表无法区分跳过检索和检索无结果。</p>
    <template v-else>
      <table>
        <thead><tr><th>顺序</th><th>知识来源</th><th>片段编号</th><th>检索分数</th></tr></thead>
        <tbody>
          <tr v-for="(item, i) in row.evidence" :key="i">
            <td>{{ i+1 }}</td><td>{{ item.name }}</td>
            <td>{{ item.chunk == null ? '—' : '#'+item.chunk }}</td>
            <td>{{ item.score == null ? '—' : item.score.toFixed(3) }}</td>
          </tr>
        </tbody>
      </table>
      <p>按本轮返回顺序排列。分数仅供本轮排序参考，无法据此判断回复质量。自定义文件名归入“其他来源”。</p>
    </template>
  </details>
</template>

<style scoped>
.evidence{border:1px solid var(--line);border-radius:14px;margin:0 0 16px;background:#fff;font-size:14px}
summary{cursor:pointer;color:var(--blue);padding:13px 16px;font-weight:600}
summary span{float:right;font-size:13px;font-weight:500;color:var(--hint)}
table{width:100%;border-collapse:collapse;font-size:13px;table-layout:fixed}
th,td{text-align:left;padding:8px 10px;border-top:1px solid var(--line);overflow-wrap:anywhere}
th{background:var(--sky);font-weight:500;color:var(--hint)}
th:first-child,td:first-child{width:13%;text-align:center;color:var(--blue)}
th:nth-child(2){width:40%}
th:last-child,td:last-child{text-align:right;padding-right:16px}
td:last-child{color:var(--blue);font-weight:600;font-variant-numeric:tabular-nums}
p{color:var(--hint);font-size:13px;padding:0 16px 12px}
table+p{padding-top:10px;border-top:1px solid var(--line)}
@media(max-width:550px){
  th,td,th:last-child,td:last-child{font-size:12px;padding:8px 3px;text-align:center}
  th:nth-child(2){width:38%}
  th:nth-child(2),td:nth-child(2){text-align:left}
  p{font-size:12px;padding-inline:10px}
}
</style>
