package sh.lumis;

import java.nio.charset.StandardCharsets;
import java.util.List;
import run.endive.runtime.ImportValues;
import run.endive.runtime.Instance;
import run.endive.wasi.WasiOptions;
import run.endive.wasi.WasiPreview1;

public final class Lumis implements AutoCloseable {
    private static final byte ERROR = 1;

    private final Instance instance;
    private final WasiPreview1 wasi;
    private final Lumis_ModuleExports exports;

    private Lumis() {
        var wasiOpts = WasiOptions.builder().inheritSystem().build();
        this.wasi = WasiPreview1.builder().withOptions(wasiOpts).build();
        var imports = ImportValues.builder().addFunction(wasi.toHostFunctions()).build();
        this.instance =
                Instance.builder(LumisModule.load())
                        .withImportValues(imports)
                        .withMachineFactory(LumisModule::create)
                        .build();
        this.exports = new Lumis_ModuleExports(this.instance);
    }

    public static Builder builder() {
        return new Builder();
    }

    public Highlighter.Builder highlighter() {
        return new Highlighter.Builder(this);
    }

    LumisResult highlight(byte[] code, byte[] theme, byte[] lang, byte[] lines, int formatter) {
        try {
            var codePtr = exports.wasmMalloc(code.length);
            exports.memory().write(codePtr, code);

            var themePtr = exports.wasmMalloc(theme.length);
            exports.memory().write(themePtr, theme);

            var langPtr = exports.wasmMalloc(lang.length);
            exports.memory().write(langPtr, lang);

            var linesPtr = 0;
            var linesLength = 0;
            if (lines != null) {
                linesLength = lines.length;
                linesPtr = exports.wasmMalloc(linesLength);
                exports.memory().write(linesPtr, lines);
            }

            var response =
                    exports.highlight(
                            codePtr,
                            code.length,
                            themePtr,
                            theme.length,
                            langPtr,
                            lang.length,
                            linesPtr,
                            linesLength,
                            formatter);

            var failed = instance.memory().read(address(response)) == ERROR;
            var payload = unpackResult(response, 1);
            if (failed) {
                return new LumisResult(
                        new IllegalArgumentException(new String(payload, StandardCharsets.UTF_8)));
            }
            return new LumisResult(payload);
        } catch (RuntimeException e) {
            return new LumisResult(e);
        }
    }

    List<String> availableLanguages() {
        return lines(exports.availableLanguages());
    }

    List<String> availableThemes() {
        return lines(exports.availableThemes());
    }

    private List<String> lines(long packed) {
        return List.of(new String(unpackResult(packed, 0), StandardCharsets.UTF_8).split("\n"));
    }

    private byte[] unpackResult(long packed, int skip) {
        var addr = address(packed);
        var len = (int) (packed & 0xFFFFFFFFL);
        var result = instance.memory().readBytes(addr + skip, len - skip);
        exports.wasmFree(addr);
        return result;
    }

    private static int address(long packed) {
        return (int) ((packed >>> 32) & 0xFFFFFFFFL);
    }

    @Override
    public void close() {
        if (wasi != null) {
            wasi.close();
        }
    }

    public static final class Builder {
        private Builder() {}

        public Lumis build() {
            return new Lumis();
        }
    }
}
