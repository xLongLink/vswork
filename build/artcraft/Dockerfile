ARG WORDCRAFT_VERSION=0.22.0

# Keep npm dependencies cached across application source changes.
FROM node:24.22.3-bookworm AS dependencies
WORKDIR /build
RUN npm install esbuild@0.28.2 --no-audit --no-fund

# Build the editor-only web app from the same release as the native CLI.
FROM rust:1-slim-trixie@sha256:bdf548b9314415469f081d13981d641e7720fb716ca288af2006993cdf8fd819 AS editor-base
RUN apt-get update && apt-get install -y --no-install-recommends git clang pkg-config && rustup target add wasm32-unknown-unknown
ARG WORDCRAFT_VERSION
ADD --checksum=sha256:6563f30aaec6217a75fa24cd7bfc0acd34342e018314669985aa91a6d03b8d98 \
    https://codeload.github.com/storytold/wordcraft/tar.gz/refs/tags/v${WORDCRAFT_VERSION} /tmp/source.tar.gz
ADD --checksum=sha256:82d12bb940e2d4e72e0d5605387fc1b8ca179044e012b620f0ce4e7440e8320e \
    https://github.com/wasm-bindgen/wasm-bindgen/releases/download/0.2.129/wasm-bindgen-0.2.129-x86_64-unknown-linux-musl.tar.gz /tmp/bindgen.tar.gz
WORKDIR /wordcraft
RUN tar xzf /tmp/source.tar.gz --strip-components=1 && \
    tar xzf /tmp/bindgen.tar.gz --strip-components=1 -C /usr/local/bin --wildcards '*/wasm-bindgen'
ENV CARGO_NET_GIT_FETCH_WITH_CLI=true CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_OPT_LEVEL=s
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    cargo fetch --locked --target wasm32-unknown-unknown
ADD --checksum=sha256:35eadfeb7e4217a933f24b73a3d190b90fed81e6c933266f092c161746c0a9eb \
    https://codeload.github.com/storytold/craft-fonts/tar.gz/b076417b5880bd4154bd22f00695b1d28c6bea83 /tmp/fonts.tar.gz
ADD --checksum=sha256:5af421ef9e710711cbc82fd835d98943ece08ceb9b486a9d67068fd5e971c090 \
    https://codeload.github.com/storytold/craft-i18n/tar.gz/02f5956811881daad9ea25c87501671b1e140a97 /tmp/i18n.tar.gz
ENV CRAFT_FONTS_DIR=/fonts CRAFT_I18N_DIR=/i18n CRAFT_FONTS_REQUIRED=1 CRAFT_I18N_REQUIRED=1
RUN mkdir /fonts /i18n /web && tar xzf /tmp/fonts.tar.gz --strip-components=1 -C /fonts && \
    tar xzf /tmp/i18n.tar.gz --strip-components=1 -C /i18n && \
    bash -c 'source packaging/env.sh && copy_docs /web'

FROM editor-base AS wordcraft
COPY patches/wordcraft/ /patches/wordcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/wordcraft/target \
    git apply /patches/wordcraft/editor-only.patch && \
    cargo build --locked --release --target wasm32-unknown-unknown -p wordcraft-web -j 4 && \
    wasm-bindgen --target web --no-typescript --remove-name-section --out-dir /web --out-name wordcraft target/wasm32-unknown-unknown/release/wordcraft-web.wasm

# Build the other canvas editors with the same pinned toolchain.
FROM editor-base AS office
WORKDIR /office
ADD --checksum=sha256:64c213260ee643c99edb1300ff047a2a00b270d7efef4aa943fec78641fdfef0 \
    https://codeload.github.com/storytold/craft-fonts/tar.gz/37827adc41fd165f9a9234ac40f94dbad353aa69 /tmp/deckcraft-fonts.tar.gz
ADD --checksum=sha256:7e3f036238f9be9f11aa886b4ae067915a9d3d7fc34a9edef459c4371d0f365c \
    https://codeload.github.com/storytold/craft-fonts/tar.gz/24784f1552471dad877558495d2f3acfc50430c5 /tmp/figcraft-fonts.tar.gz
ADD --checksum=sha256:42d18bcd8c4c381ed3793dea5c05c865fdd041d0f8b430892c9d7593d254267d \
    https://codeload.github.com/storytold/craft-fonts/tar.gz/16bbfc3d451fad51971ca3f2a28c1e69e279b67c /tmp/vectorcraft-fonts.tar.gz
ADD --checksum=sha256:fd0a918e08537816453dc5e37962c14a1b2068d89b2c966b34f877901fd08f84 \
    https://codeload.github.com/storytold/craft-fonts/tar.gz/aced4137c022f1f587624d48e81ec77e1914a9cc /tmp/texturecraft-fonts.tar.gz
ADD --checksum=sha256:f1b03166ebf06e3ff0adcbdd53d343bee9e560423eb17ac1273fab9bff92eef9 \
    https://codeload.github.com/storytold/craft-fonts/tar.gz/c1db6d1a8ed772191241c3d185e2104be84d8691 /tmp/materialcraft-fonts.tar.gz
ADD --checksum=sha256:aee799c3c160d36dbc845d569e2adb0a3e1566768e42e133f2e10602433c9a88 \
    https://codeload.github.com/storytold/craft-fonts/tar.gz/cc9269cd8d8258785dac603fba3122e5d2556795 /tmp/photocraft-fonts.tar.gz
ADD --checksum=sha256:1b8964e1fd2ba90d904a364629cfd1f2910a6c1331bf95a1c2c2636cd63b8e07 \
    https://codeload.github.com/storytold/craft-i18n/tar.gz/9fa32aecf2759cd61bb216a958df68da619798f3 /tmp/cadcraft-i18n.tar.gz
ADD --checksum=sha256:86a570be1df1f6682db0f278b1b42844c792d540f45e3c058fa445822b5dcf63 \
    https://codeload.github.com/storytold/craft-i18n/tar.gz/dcb9ad74b863b0f067c30ec55c313eb881a96aff /tmp/designcraft-i18n.tar.gz
ADD --checksum=sha256:a3b6455fcf158af6eaf8b78ff98ef4b5285ba4b9857d35daa05a1fdc65002ef0 \
    https://codeload.github.com/storytold/craft-i18n/tar.gz/866aff71dd63d8369eb100b9c432b5af1400c22a /tmp/pdfcraft-i18n.tar.gz
ADD --checksum=sha256:5f02e8f1380ab5a6ced4b61c04509d9cccfcdfe5805edcb16b23992d90769814 \
    https://codeload.github.com/storytold/craft-i18n/tar.gz/e56d26244bbac099bfd42e23fb12f78a4be418a7 /tmp/photocraft-i18n.tar.gz
ADD --checksum=sha256:dae528f61a6c9b2c9b12a7edb0c3f804d982c3233b07ca804dfafacc7ddcacff \
    https://codeload.github.com/storytold/craft-i18n/tar.gz/3cb11a36a58c5eabfd3a768448b55fdf086885bf /tmp/texturecraft-i18n.tar.gz
ADD --checksum=sha256:5c1c5799716c3bd0ce7f4962329e7a750a1810fc2f60d0ee662960203d9b2b1a \
    https://codeload.github.com/storytold/gridcraft/tar.gz/refs/tags/v0.20.0 /tmp/gridcraft.tar.gz
ADD --checksum=sha256:3eeca5e71c3ee75d050a4e6f9017921bcb59e1a643c775eabc7e33b3b54f2436 \
    https://codeload.github.com/storytold/deckcraft/tar.gz/refs/tags/v0.20.0 /tmp/deckcraft.tar.gz
ADD --checksum=sha256:61c3c71223d1621f3079f83a188490f9fb1f82c6357a3bb83cab5470e9896824 \
    https://codeload.github.com/storytold/cadcraft/tar.gz/refs/tags/v0.22.1 /tmp/cadcraft.tar.gz
ADD --checksum=sha256:1a83289567de6ec860426f3020d9d572a42180b6744894024b0dc6466a112527 \
    https://codeload.github.com/storytold/figcraft/tar.gz/refs/tags/v0.21.0 /tmp/figcraft.tar.gz
ADD --checksum=sha256:d2ddfe2f5329de2fe09cb729a03de80aa3765b89b81c132903b9851c72407541 \
    https://codeload.github.com/storytold/pdfcraft/tar.gz/refs/tags/v0.23.2 /tmp/pdfcraft.tar.gz
ADD --checksum=sha256:228c923d52bf82a526ccecd02c706d11de34ce5bb486aaf9de986622301b7fce \
    https://codeload.github.com/storytold/vectorcraft/tar.gz/refs/tags/v0.27.0 /tmp/vectorcraft.tar.gz
ADD --checksum=sha256:a0c43156a4ee4b4c2bc541f0dca7e580c78e26ae64680b67a8e44264b3dda448 \
    https://codeload.github.com/storytold/anicraft/tar.gz/refs/tags/v0.3.0 /tmp/anicraft.tar.gz
ADD --checksum=sha256:69031c962bbae181a23007a9bb4e37d59a944dd3f224434f6f4f90729082d054 \
    https://codeload.github.com/storytold/texturecraft/tar.gz/refs/tags/v0.7.4 /tmp/texturecraft.tar.gz
ADD --checksum=sha256:030f485826b2ffcdd15af65e1d956899cdc60f546a506e4d1467a55c7e183a21 \
    https://codeload.github.com/storytold/designcraft/tar.gz/refs/tags/v0.23.0 /tmp/designcraft.tar.gz
ADD --checksum=sha256:cb62f2802ef562a50bab5625a8829d89d36e23852d1d33ed6f4d963448f200ce \
    https://codeload.github.com/storytold/soundcraft/tar.gz/refs/tags/v0.21.0 /tmp/soundcraft.tar.gz
ADD --checksum=sha256:38375a46f79e5c4c4da3036c91a98c58640b4cabbbf87f9e026a3e87149e8284 \
    https://codeload.github.com/storytold/effectcraft/tar.gz/refs/tags/v0.27.0 /tmp/effectcraft.tar.gz
ADD --checksum=sha256:508a630e70b96e7d187146eab0dce41887bd81262193b9bf2aba070f1e504101 \
    https://codeload.github.com/storytold/filmcraft/tar.gz/refs/tags/v0.21.1 /tmp/filmcraft.tar.gz
ADD --checksum=sha256:529fdfbfef1fdcce15e17ab30b82c6706dabca91b674a79a7aece9de0b5bf176 \
    https://codeload.github.com/storytold/lightcraft/tar.gz/refs/tags/v0.23.0 /tmp/lightcraft.tar.gz
ADD --checksum=sha256:0b3f0c69b11eb904e3b611ece4f5ca1f6a7e0a143057b86646af98d2d0634a92 \
    https://codeload.github.com/storytold/materialcraft/tar.gz/refs/tags/v0.5.0 /tmp/materialcraft.tar.gz
ADD --checksum=sha256:d07697ebbc992b8a2bb6dc7d02c5e58aa898812ceef686131c1ecb1db519c34d \
    https://codeload.github.com/storytold/photocraft/tar.gz/refs/tags/v0.24.6 /tmp/photocraft.tar.gz
ADD --checksum=sha256:9687f3bb551b9f66f37ed32a40d7913a00f7962db653054e56857bc306c3227f \
    https://github.com/wasm-bindgen/wasm-bindgen/releases/download/0.2.130/wasm-bindgen-0.2.130-x86_64-unknown-linux-musl.tar.gz /tmp/bindgen130.tar.gz
RUN mkdir /bindgen130 && tar xzf /tmp/bindgen130.tar.gz --strip-components=1 -C /bindgen130 --wildcards '*/wasm-bindgen'
COPY editor.sh /editor.sh

# Cache each editor separately and reuse compiled dependencies across builds.
COPY patches/gridcraft/ /patches/gridcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh gridcraft
COPY patches/deckcraft/ /patches/deckcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh deckcraft
COPY patches/cadcraft/ /patches/cadcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh cadcraft
COPY patches/figcraft/ /patches/figcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh figcraft
COPY patches/pdfcraft/ /patches/pdfcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh pdfcraft
COPY patches/vectorcraft/ /patches/vectorcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh vectorcraft
COPY patches/document.rs ./
COPY patches/anicraft/ /patches/anicraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh anicraft
COPY patches/texturecraft/ /patches/texturecraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh texturecraft
COPY patches/designcraft/ /patches/designcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh designcraft
COPY patches/soundcraft/ /patches/soundcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh soundcraft
COPY patches/effectcraft/ /patches/effectcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh effectcraft
COPY patches/filmcraft/ /patches/filmcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh filmcraft
COPY patches/lightcraft/ /patches/lightcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh lightcraft
COPY patches/materialcraft/ /patches/materialcraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh materialcraft
COPY patches/photocraft/ /patches/photocraft/
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/src/target,sharing=locked bash /editor.sh photocraft

# Keep the native CLI out of the web build.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS downloads
ARG WORDCRAFT_VERSION
ARG RELEASE=https://github.com/storytold/wordcraft/releases/download/v${WORDCRAFT_VERSION}
ADD --checksum=sha256:44e619c10939af38dc94b10a5092f3d427899b1dafad6119a5b82aea800d6293 \
    ${RELEASE}/wordcraft-${WORDCRAFT_VERSION}-linux-x86_64.tar.gz /tmp/wordcraft.tar.gz
WORKDIR /opt/crafts
RUN mkdir -p bin native/wordcraft && \
    tar xzf /tmp/wordcraft.tar.gz --strip-components=1 --no-same-owner --exclude='*/bin/wordcraft' -C native/wordcraft && \
    ln -s ../native/wordcraft/bin/wordcraft-cli bin/
COPY --from=wordcraft /web web/wordcraft
COPY --from=office /editors web/

# Each document gets fresh bindings without pinning a module URL per tab.
FROM dependencies AS bindings
RUN --mount=from=downloads,source=/opt/crafts/web,target=/web \
    node_modules/.bin/esbuild /web/*/*.js --bundle --minify --format=iife --global-name=editor \
    --banner:js='export default function createEditor() { const moduleUrl = import.meta.url;' \
    --define:import.meta.url=moduleUrl --footer:js='return editor; }' \
    --log-override:duplicate-object-key=silent --outdir=/bindings

# Bake TextureCraft's default reflections with its own WASM renderer.
RUN --network=none --mount=from=downloads,source=/opt/crafts/web,target=/web \
    node --input-type=module <<'EOF'
import { readFileSync, writeFileSync } from 'node:fs';
import createEditor from '/bindings/texturecraft/texturecraft.js';
const editor = createEditor();
editor.initSync({ module: readFileSync('/web/texturecraft/texturecraft_bg.wasm') });
writeFileSync('/bindings/texturecraft/studio.bin', editor.bake_studio());
EOF
FROM downloads AS assets
COPY --from=bindings /bindings/ web/
COPY templates/ web/templates/
RUN bin/wordcraft-cli run --template blank --save /opt/crafts/web/templates/blank.docx

FROM scratch
COPY --from=assets /opt/crafts/web/ /
