#!/usr/bin/env bb

(ns publish-packages
  (:require [clojure.string :as str]
            [babashka.process :as proc]
            [cheshire.core :as json]))

(def PACKAGE_PATHS {:version "./packages/version"
                    :core "./packages/core"
                    :admin "./packages/admin"
                    :react-common "./packages/react-common"
                    :react "./packages/react"
                    :react-native "./packages/react-native"
                    :cli "./packages/cli"
                    :platform "./packages/platform"
                    :create-instant-app "./packages/create-instant-app"
                    :mcp "./packages/mcp"
                    :components "./packages/components"
                    :solidjs "./packages/solidjs"
                    :svelte "./packages/svelte"
                    :vue "./packages/vue"
                    :react-native-mmkv "./packages/react-native-mmkv"
                    :expo-sqlite "./packages/expo-sqlite"
                    :resumable-stream "./packages/resumable-stream"
                    :webhooks "./packages/webhooks"})

(defn package-json-path [main]
  (str main "/package.json"))

(defn jq-set! [path k v]
  (spit path
        (:out (proc/sh "jq" (str k "=\"" v "\"") path))))

;; Fork publishing: set NPM_PUBLISH_SCOPE to publish `@instantdb/*` packages
;; under a different scope you own instead of the real `@instantdb` packages.
;; Only rewrites package.json (name + internal cross-package deps) on the CI
;; checkout; nothing here touches what's committed to the repo.
(def npm-scope (or (System/getenv "NPM_PUBLISH_SCOPE") "@instantdb"))

(defn jq-rewrite-scope! [path]
  (let [filter (str
                "(.name |= sub(\"^@instantdb/\"; \"" npm-scope "/\"))"
                " | (if has(\"dependencies\") then .dependencies |= with_entries(.key |= sub(\"^@instantdb/\"; \"" npm-scope "/\")) else . end)"
                " | (if has(\"peerDependencies\") then .peerDependencies |= with_entries(.key |= sub(\"^@instantdb/\"; \"" npm-scope "/\")) else . end)"
                " | (if has(\"devDependencies\") then .devDependencies |= with_entries(.key |= sub(\"^@instantdb/\"; \"" npm-scope "/\")) else . end)")]
    (spit path (:out (proc/sh "jq" filter path)))))

(defn set-package-scopes!
  "Rewrite the @instantdb scope to npm-scope across all packages, if set"
  []
  (when (not= npm-scope "@instantdb")
    (doseq [[k path] PACKAGE_PATHS]
      (println (str "[" (name k) "] scope -> " npm-scope))
      (jq-rewrite-scope! (package-json-path path)))))

(defn has-dependency? [path dep]
  (get-in (json/parse-string (slurp path) false) ["dependencies" dep]))

(defn set-package-versions!
  "Update all package.jsons with the given version"
  [v]
  ;; npm expects plain semver, so strip a leading "v" when writing package.json
  (let [package-version (str/replace-first v #"^v" "")]
    (doseq [[k path] PACKAGE_PATHS]
      (println (str "[" (name k) "] set version = " package-version))
      (jq-set! (package-json-path path) ".version" package-version))))

(defn publish-packages! [tag]
  (println "[publish] pnpm publish-packages")
  (if tag
    (proc/shell "pnpm" "publish-packages" "--" "--tag" tag)
    (proc/shell "pnpm" "publish-packages")))

(defn get-version []
  (let [file "packages/version/src/version.ts"
        version (->> (slurp file)
                     (re-find #"const version = '(v\d+\.\d+\.\d+[^']*)'")
                     last)]
    (assert version (format "Could not version in %s file" file))
    version))

(defn -main [& args]
  (let [tag (first args)
        version (get-version)]
    (if tag
      (when (not (str/includes? version tag))
        (println (format "When publishing the `%s` tag, the version must contain the tag (e.g. v0.1.2-%s.0)."
                         tag tag))
        (println (format "You provided %s" version))
        (System/exit 1))
      (when (not (re-find #"^v\d+\.\d+\.\d+$" version))
        (println (format "Version should match format v0.1.2, but you provided %s"
                         version))
        (System/exit 1)))
    (set-package-scopes!)
    (set-package-versions! version)
    (publish-packages! tag)
    (set-package-versions! "0.0.0")))

(when (= *file* (System/getProperty "babashka.file"))
  (apply -main *command-line-args*))
