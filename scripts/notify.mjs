// Avisos de confirmação do convite da Alice. Roda pelo GitHub Actions a cada 5 minutos.
// Precisa do segredo FIREBASE_SA (chave da conta de serviço do Firebase do projeto da Alice, em JSON).
import admin from 'firebase-admin';
import webpush from 'web-push';

const PROJ = 'jardim-da-alice-cef5d';
if (!process.env.FIREBASE_SA) { console.log('FIREBASE_SA não configurado; nada a fazer.'); process.exit(0); }
const SA = JSON.parse(process.env.FIREBASE_SA);
if (SA.project_id !== PROJ) { console.log('ERRO: a chave FIREBASE_SA é de outro projeto (' + SA.project_id + '). Use a chave do projeto ' + PROJ + '.'); process.exit(1); }
admin.initializeApp({ credential: admin.credential.cert(SA), projectId: PROJ });
const db = admin.firestore();

// Chaves do Web Push: criadas na primeira execução. A privada fica em "secrets" (ninguém lê pelo app).
const secretRef = db.collection('secrets').doc('vapid');
let keys = (await secretRef.get()).data();
if (!keys || !keys.privateKey) { keys = webpush.generateVAPIDKeys(); await secretRef.set(keys); console.log('Chaves de notificação criadas.'); }
const pubRef = db.collection('config').doc('vapid');
if (((await pubRef.get()).data() || {}).publicKey !== keys.publicKey) await pubRef.set({ publicKey: keys.publicKey });
webpush.setVapidDetails('https://jardimdaalice.github.io/', keys.publicKey, keys.privateKey);

const estRef = db.collection('sistema').doc('notif');
const est = (await estRef.get()).data();

// Notificação de teste pedida pelo painel (botão "Testar notificação")
const teste = (await db.collection('config').doc('notifTeste').get()).data();
if (teste && teste.em && (!est || !est.teste || teste.em.toMillis() > est.teste.toMillis())) {
  const subsT = (await db.collection('pushSubs').get()).docs.map(d => { try { return { ref: d.ref, sub: JSON.parse(d.data().sub) }; } catch (e) { return null; } }).filter(t => t && t.sub && t.sub.endpoint);
  let ok = 0;
  for (const t of subsT) {
    try { await webpush.sendNotification(t.sub, JSON.stringify({ title: 'Jardim da Alice', body: '🔔 Teste do robô: os avisos com o app fechado estão funcionando!', tag: 'teste-robo', url: 'painel.html#config' }), { TTL: 3600 }); ok++; }
    catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await t.ref.delete(); }
  }
  await estRef.set({ teste: teste.em }, { merge: true });
  console.log('Teste enviado para', ok, 'aparelho(s).');
}
if (!est || !est.ultimo) { await estRef.set({ ultimo: admin.firestore.Timestamp.now() }, { merge: true }); console.log('Primeira execução: avisos a partir de agora.'); process.exit(0); }

const snap = await db.collection('rsvps').where('criadoEm', '>', est.ultimo).where('criadoEm', '<=', admin.firestore.Timestamp.now()).orderBy('criadoEm').get();
if (snap.empty) { console.log('Nenhuma resposta nova.'); process.exit(0); }
// nunca avança o marcador para depois de agora (protege contra uma data futura gravada por engano)
const agora = admin.firestore.Timestamp.now();
const ultDoc = snap.docs[snap.docs.length - 1].data().criadoEm;
const ultimo = ultDoc && ultDoc.toMillis() < agora.toMillis() ? ultDoc : agora;
const ehAcomp = r => /^Acompanhante de /.test(r.nomesAcomp || '');
const novos = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => r.origem !== 'painel' && !ehAcomp(r));

const subs = (await db.collection('pushSubs').get()).docs
  .map(d => { try { return { ref: d.ref, sub: JSON.parse(d.data().sub) }; } catch (e) { return null; } })
  .filter(t => t && t.sub && t.sub.endpoint);

let msgs;
if (novos.length > 3) {
  const vao = novos.filter(r => r.vai);
  msgs = [{ title: 'Jardim da Alice', tag: 'resumo-' + Date.now(), body: `🌸 ${novos.length} novas respostas (${vao.length} confirmadas): ` + novos.map(r => r.nome.split(' ')[0]).join(', ') }];
} else {
  msgs = novos.map(r => ({
    title: 'Jardim da Alice', tag: 'rsvp-' + r.id,
    body: (r.vai ? `🌸 ${r.nome} confirmou presença!` : `🍂 ${r.nome} não vai poder ir.`) + (r.nomesAcomp ? ' ' + r.nomesAcomp : '')
  }));
}

let enviados = 0;
for (const t of subs) {
  for (const m of msgs) {
    try { await webpush.sendNotification(t.sub, JSON.stringify({ ...m, url: 'painel.html#convidados' }), { TTL: 86400 }); enviados++; }
    catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { await t.ref.delete(); console.log('Aparelho removido (inscrição expirada).'); break; }
      console.log('Falha ao enviar:', e.statusCode || e.message);
    }
  }
}
await estRef.set({ ultimo }, { merge: true });
console.log(`Respostas novas: ${novos.length}. Avisos enviados: ${enviados}. Aparelhos: ${subs.length}.`);
