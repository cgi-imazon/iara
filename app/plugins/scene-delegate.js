// Config plugin: ciclo de vida por cena (UIScene) no iOS.
//
// Build feito com o SDK do iOS 27 (Xcode 27) é morto pelo próprio iOS 27 ao
// abrir se o app não declara cenas: o crash de 20/10/2026 (build 13, iPhone de um
// fiscal, iOS 27.0.1) parou em _UIApplicationEvaluateRuntimeIssueForNoScene-
// LifecycleAdoption, antes de qualquer código nosso. O template do Expo 57 ainda
// cria a janela no AppDelegate, então este plugin, a cada prebuild:
//   1. declara a cena no Info.plist (UIApplicationSceneManifest);
//   2. escreve o SceneDelegate.swift, que cria a janela A PARTIR da cena e
//      sobe o React Native nela;
//   3. tira do AppDelegate a criação da janela (fica só a fábrica do RN e as
//      opções de abertura, que o SceneDelegate usa).
const fs = require('fs');
const path = require('path');
const { withInfoPlist, withDangerousMod, withXcodeProject, IOSConfig } = require('expo/config-plugins');

const SCENE_DELEGATE = `import UIKit
import React

// Gerado por app/plugins/scene-delegate.js. Não editar à mão: o prebuild reescreve.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene,
          let appDelegate = UIApplication.shared.delegate as? AppDelegate,
          let factory = appDelegate.reactNativeFactory else { return }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.window = window
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: appDelegate.launchOptions)
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    guard let url = URLContexts.first?.url else { return }
    _ = RCTLinkingManager.application(UIApplication.shared, open: url, options: [:])
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    _ = RCTLinkingManager.application(
      UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
  }
}
`;

const JANELA_NO_APP_DELEGATE = `#if os(iOS) || os(tvOS)
    window = UIWindow(frame: UIScreen.main.bounds)
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)
#endif`;

const MARCA_PROPRIEDADES = '  var reactNativeFactory: RCTReactNativeFactory?\n';

function ajustarAppDelegate(conteudo) {
  if (conteudo.includes('self.launchOptions = launchOptions')) return conteudo; // já aplicado
  if (!conteudo.includes(JANELA_NO_APP_DELEGATE) || !conteudo.includes(MARCA_PROPRIEDADES)) {
    throw new Error('scene-delegate: AppDelegate.swift não tem o bloco da janela do template do Expo');
  }
  return conteudo
    .replace(
      MARCA_PROPRIEDADES,
      `${MARCA_PROPRIEDADES}  var launchOptions: [UIApplication.LaunchOptionsKey: Any]?\n`
    )
    .replace(
      JANELA_NO_APP_DELEGATE,
      '    // A janela nasce da cena, no SceneDelegate (plugins/scene-delegate.js).\n    self.launchOptions = launchOptions'
    );
}

module.exports = function sceneDelegate(config) {
  config = withInfoPlist(config, (cfg) => {
    cfg.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
          },
        ],
      },
    };
    return cfg;
  });

  config = withDangerousMod(config, [
    'ios',
    (cfg) => {
      const pasta = path.join(cfg.modRequest.platformProjectRoot, cfg.modRequest.projectName);
      fs.writeFileSync(path.join(pasta, 'SceneDelegate.swift'), SCENE_DELEGATE);
      const appDelegate = path.join(pasta, 'AppDelegate.swift');
      fs.writeFileSync(appDelegate, ajustarAppDelegate(fs.readFileSync(appDelegate, 'utf8')));
      return cfg;
    },
  ]);

  return withXcodeProject(config, (cfg) => {
    const nome = cfg.modRequest.projectName;
    const arquivo = `${nome}/SceneDelegate.swift`;
    if (!cfg.modResults.hasFile(arquivo)) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
        filepath: arquivo,
        groupName: nome,
        project: cfg.modResults,
      });
    }
    return cfg;
  });
};
