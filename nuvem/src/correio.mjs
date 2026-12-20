const escapar = texto => texto.replaceAll(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

// O nome da conta é texto livre do cadastro e não entra no e-mail.
export function redefinicao({ email, link }) {
  return {
    to: email,
    subject: 'Crie uma nova senha no Rabiscaí',
    text: `Para criar uma nova senha no Rabiscaí, abra o link abaixo. Ele vale por 1 hora e funciona uma vez.\n\n${link}\n\n` +
      'Se você não pediu, ignore este e-mail. Sua senha continua a mesma.\n',
    html: '<p>Para criar uma nova senha no Rabiscaí, abra o link abaixo. Ele vale por 1 hora e funciona uma vez.</p>' +
      `<p><a href="${escapar(link)}" style="display:inline-block;padding:10px 16px;border-radius:10px;background:#6b53cc;color:#fff;text-decoration:none">Criar nova senha</a></p>` +
      '<p style="color:#707181">Se você não pediu, ignore este e-mail. Sua senha continua a mesma.</p>',
  }
}

// Transporte trocável nos testes. A falha registra só o código: nada de endereço, link ou token.
export async function enviar(env, mensagem) {
  try {
    await env.EMAIL.send({ ...mensagem, from: { email: env.EMAIL_REMETENTE, name: 'Rabiscaí' } })
  } catch (erro) {
    const codigo = typeof erro?.code === 'string' ? erro.code : erro?.name ?? 'Erro'
    console.error(JSON.stringify({ evento: 'email_falhou', codigo }))
  }
}
