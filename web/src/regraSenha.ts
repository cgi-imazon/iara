// A régua da senha que a pessoa cria: a mesma de `senhaDefinitivaValida`
// (supabase/functions/admin-usuarios/senha.ts) e do Auth (8 caracteres, maiúscula, minúscula
// e números; supabase/config.toml e o painel de produção). Uma só na web, para
// "Crie sua senha" e "Mudar senha" não divergirem.
export function problemaDaSenha(senha: string, repetida: string): string | null {
  if (senha.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.'
  if (!/[a-z]/.test(senha) || !/[A-Z]/.test(senha) || !/[0-9]/.test(senha))
    return 'Use letra maiúscula, letra minúscula e número.'
  if (senha !== repetida) return 'As duas senhas não são iguais.'
  return null
}

// O Auth responde em inglês. As recusas que a pessoa pode provocar viram frase.
export function erroDoAuth(mensagem: string): string {
  const m = mensagem.toLowerCase()
  if (m.includes('different from the old')) return 'A senha nova precisa ser diferente da atual.'
  // Com a recusa de senha vazada ligada, o Auth diz "known to be weak and easy
  // to guess" (código weak_password, motivo pwned).
  if (m.includes('easy to guess') || m.includes('pwned') || m.includes('leaked'))
    return 'Esta senha aparece em listas de senhas vazadas na internet. Escolha outra.'
  if (m.includes('weak') || m.includes('at least')) return 'Senha fraca: use pelo menos 8 caracteres, com letra maiúscula, letra minúscula e número.'
  return 'Não foi possível trocar a senha. Tente de novo em alguns minutos.'
}
