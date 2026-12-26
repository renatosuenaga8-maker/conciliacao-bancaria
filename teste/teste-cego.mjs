// Teste cego: gera N meses novos e aleatórios (outra loja, outro banco, outros nomes, valores e taxas) e mede a conciliação.
// Uso: node teste/teste-cego.mjs <semente-inicial> <quantidade>     (precisa de python3 com openpyxl e reportlab)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const [ini = 1000, n = 50] = process.argv.slice(2).map(Number);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cego-'));
const total = {};
for (let s = ini; s < ini + n; s++) {
  const pasta = path.join(tmp, `m${s}`), saida = path.join(tmp, `r${s}.json`);
  execFileSync('python3', ['-I', 'ferramentas/gerador-dados/gerar_teste_cego.py', pasta, String(s)]);
  try { execFileSync('node', ['teste/avaliar.mjs', pasta], { env: { ...process.env, SAIDA: saida }, stdio: 'ignore' }); } catch (e) { /* o resultado fica no arquivo */ }
  for (const l of JSON.parse(fs.readFileSync(saida, 'utf8'))) {
    const t = total[l.modo] = total[l.modo] || { combinacoes: 0, perfeitas: 0, paresCertos: 0, paresTotal: 0, paresErrados: 0 };
    const [a, b] = l.paresCertos.split('/').map(Number);
    t.combinacoes++; t.perfeitas += l.ok ? 1 : 0; t.paresCertos += a; t.paresTotal += b; t.paresErrados += l.paresErrados;
  }
}
const resumo = { meses: n, sementes: `${ini}-${ini + n - 1}`, formatos: 'extrato OFX, CSV e PDF x planilha XLSX e CSV', ...total };
console.log(JSON.stringify(resumo, null, 1));
fs.writeFileSync('teste/resultado-teste-cego.json', JSON.stringify(resumo, null, 1));
