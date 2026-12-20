// O plugin de worklets precisa ser o ÚLTIMO da lista: é exigência do
// react-native-reanimated 4, que entrou com o menu lateral do UX-UI v1.
// Sem ele, a animação do drawer quebra em runtime, não em build.
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: ['react-native-worklets/plugin'],
  };
};
