// Configuração do Metro. Existe por um motivo prático: o observador de
// arquivos estourava o limite do sistema (ENOSPC, fs.inotify.max_user_watches)
// tentando vigiar coisas que não servem para o build Android.
//
// Fora da lista abaixo: os prebuilds de iOS que vêm dentro do expo-camera
// (xcframework, dSYMs) e as saídas do Gradle, que mudam a cada build e não
// entram no bundle.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.resolver.blockList = [
  /.*\/prebuilds\/.*/,
  /.*\.xcframework\/.*/,
  /.*\.dSYM\/.*/,
  /.*\/android\/build\/.*/,
  /.*\/android\/app\/build\/.*/,
  /.*\/android\/\.gradle\/.*/,
];

module.exports = config;
