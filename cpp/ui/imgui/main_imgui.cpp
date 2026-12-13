#include "core/app_paths.hpp"
#include "core/config.hpp"
#include "core/hst_score.hpp"
#include "core/i18n.hpp"
#include "media/asset_manager.hpp"
#include "media/audio_engine.hpp"
#include "ui/common/ui_helpers.hpp"
#include "ui/imgui/imgui_app.hpp"

#include <cmath>
#include <cstdio>
#include <filesystem>
#include <memory>
#include <string>

#if defined(__EMSCRIPTEN__)
#include <emscripten/emscripten.h>

namespace {

struct WasmSession {
    llk2::core::AppPaths paths;
    llk2::core::Config config;
    llk2::core::I18n i18n;
    llk2::core::HighScoreTable scores;
    llk2::media::AssetManager assets;
    llk2::media::AudioEngine audio;
    std::unique_ptr<llk2::ui::imgui::ImGuiApp> app;
    bool loop_registered = false;
};

std::unique_ptr<WasmSession> g_wasm;
std::string g_wasm_last_error;

void wasm_main_loop(void* arg) {
    auto* sess = static_cast<WasmSession*>(arg);
    if (!sess || !sess->app) return;
    sess->app->step_frame();
}

} // namespace

extern "C" {

EMSCRIPTEN_KEEPALIVE
const char* llk2_wasm_last_error() {
    return g_wasm_last_error.c_str();
}

EMSCRIPTEN_KEEPALIVE
int llk2_wasm_start(const char* data_dir_cstr, const char* forced_lang_cstr) {
    g_wasm_last_error.clear();
    if (g_wasm && g_wasm->app) {
        return 0;
    }

    auto sess = std::make_unique<WasmSession>();
    std::filesystem::path custom_data_dir = (data_dir_cstr && *data_dir_cstr)
                                                ? std::filesystem::path(data_dir_cstr)
                                                : std::filesystem::path("/llk2-data");
    sess->paths = llk2::core::AppPaths::resolve("llk2-imgui", custom_data_dir);
    sess->paths.ensure_data_dir();

    sess->config.load(sess->paths.config_file());
    if (std::filesystem::exists(sess->paths.locales_dir())) {
        sess->i18n.load_locales_dir(sess->paths.locales_dir());
    }
    // Apply browser-detected language only when no language is saved in config.json yet,
    // or when explicitly forced via a "!" prefix (e.g. URL ?lang=zh-TW -> "!zh-TW").
    if (forced_lang_cstr && *forced_lang_cstr) {
        std::string fl(forced_lang_cstr);
        if (fl[0] == '!') {
            sess->config.language = fl.substr(1);
        } else if (sess->config.language.empty()) {
            sess->config.language = fl;
        }
    }
    if (sess->config.language.empty() || !sess->i18n.set_language(sess->config.language)) {
        sess->config.language = "en";
        sess->i18n.set_language(sess->config.language);
    }

    if (!sess->scores.load_json(sess->paths.scores_file())) {
        if (!sess->scores.load_legacy_hst(sess->paths.legacy_hst_file())) {
            sess->scores.reset_empty();
        }
    }

    std::string err;
    if (!sess->assets.auto_load(sess->paths.data_dir, &err)) {
        g_wasm_last_error = err;
        std::fprintf(stderr, "[llk2-wasm] Missing assets: %s\n", err.c_str());
        return 1;
    }

    // Never leave NativeOS selected on Web
    if (sess->config.midi_backend == llk2::core::MidiBackend::NativeOS) {
        sess->config.midi_backend = llk2::core::MidiBackend::EmbeddedSoundFont;
    }

    sess->audio.init(sess->assets, sess->config, &err);

    sess->app = std::make_unique<llk2::ui::imgui::ImGuiApp>(
        sess->assets, sess->audio, sess->config, sess->i18n, sess->scores, sess->paths.data_dir);
    if (!sess->app->init(false, &err)) {
        g_wasm_last_error = err;
        std::fprintf(stderr, "[llk2-wasm] Failed to initialize UI: %s\n", err.c_str());
        sess->audio.shutdown();
        return 2;
    }

    g_wasm = std::move(sess);
    g_wasm->loop_registered = true;
    emscripten_set_main_loop_arg(wasm_main_loop, g_wasm.get(), 0, 0);
    return 0;
}

EMSCRIPTEN_KEEPALIVE
int llk2_wasm_load_soundfont(const char* sf2_path) {
    if (!g_wasm || !g_wasm->app || !sf2_path || !*sf2_path) return 0;
    return g_wasm->app->reload_soundfont(sf2_path) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
void llk2_wasm_notify_file_choice(int action_id, const char* path) {
    if (!g_wasm || !g_wasm->app || !path || !*path) return;
    g_wasm->app->enqueue_file_choice(action_id, path);
}

EMSCRIPTEN_KEEPALIVE
int llk2_wasm_reload_assets() {
    if (!g_wasm || !g_wasm->app) return 0;
    std::string err;
    if (!g_wasm->app->reload_assets_and_audio(&err)) {
        g_wasm_last_error = err;
        return 0;
    }
    return 1;
}

EMSCRIPTEN_KEEPALIVE
void llk2_wasm_set_canvas_size(int w, int h) {
    if (!g_wasm || !g_wasm->app) return;
    g_wasm->app->resize_canvas(w, h);
}

EMSCRIPTEN_KEEPALIVE
void llk2_wasm_set_language(const char* lang) {
    if (!g_wasm || !g_wasm->app || !lang || !*lang) return;
    g_wasm->app->set_language(lang);
}

EMSCRIPTEN_KEEPALIVE
void llk2_wasm_resume_audio() {
    if (!g_wasm) return;
    g_wasm->audio.resume_device();
}

EMSCRIPTEN_KEEPALIVE
const char* llk2_wasm_get_soundfont_name() {
    if (!g_wasm) return "None";
    return g_wasm->audio.active_soundfont_name().c_str();
}

EMSCRIPTEN_KEEPALIVE
int llk2_wasm_has_ost() {
    if (!g_wasm) return 0;
    return g_wasm->audio.has_ost_available() ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
void llk2_wasm_new_game() {
    if (!g_wasm || !g_wasm->app) return;
    g_wasm->app->trigger_new_game();
}

EMSCRIPTEN_KEEPALIVE
int llk2_wasm_get_tiles_left() {
    if (!g_wasm || !g_wasm->app) return -1;
    return g_wasm->app->game_state().board().tiles_left();
}

} // extern "C"

int main() {
    return 0;
}

#else

int main(int argc, char* argv[]) {
    std::filesystem::path custom_data_dir;
    std::filesystem::path custom_assets_dir;
    std::filesystem::path screenshot_path;
    std::filesystem::path explain_screenshot_path;
    std::filesystem::path about_screenshot_path;
    std::filesystem::path endless_screenshot_path;
    std::string forced_lang;
    bool smoke_test = false;

    for (int i = 1; i < argc; ++i) {
        std::string arg = argv[i];
        if (arg == "--data-dir" && i + 1 < argc) {
            custom_data_dir = argv[++i];
        } else if (arg == "--assets" && i + 1 < argc) {
            custom_assets_dir = argv[++i];
        } else if (arg == "--smoke-test") {
            smoke_test = true;
        } else if (arg == "--screenshot" && i + 1 < argc) {
            screenshot_path = argv[++i];
        } else if (arg == "--explain-screenshot" && i + 1 < argc) {
            explain_screenshot_path = argv[++i];
        } else if (arg == "--about-screenshot" && i + 1 < argc) {
            about_screenshot_path = argv[++i];
        } else if (arg == "--endless-screenshot" && i + 1 < argc) {
            endless_screenshot_path = argv[++i];
        } else if (arg == "--lang" && i + 1 < argc) {
            forced_lang = argv[++i];
        }
    }

    auto paths = llk2::core::AppPaths::resolve(argc > 0 ? argv[0] : nullptr, custom_data_dir);
    std::filesystem::path work_dir = paths.data_dir;

    llk2::core::Config config;
    config.load(paths.config_file());

    if (!forced_lang.empty()) {
        config.language = forced_lang;
    }
    llk2::core::I18n i18n;
    if (auto bundled_loc = paths.find_resource("locales"); !bundled_loc.empty()) {
        i18n.load_locales_dir(bundled_loc);
    }
    if (std::filesystem::exists(paths.locales_dir())) {
        i18n.load_locales_dir(paths.locales_dir());
    }
    if (config.language.empty() || !i18n.set_language(config.language)) {
        config.language = i18n.detect_system_language();
        i18n.set_language(config.language);
    }

    llk2::core::HighScoreTable scores;
    if (!scores.load_json(paths.scores_file())) {
        if (!scores.load_legacy_hst(paths.legacy_hst_file())) {
            scores.reset_empty();
        }
    }

    llk2::media::AssetManager assets;
    std::string err;
    bool assets_ok = false;
    if (!custom_assets_dir.empty()) {
        assets_ok = assets.load_from_dir(custom_assets_dir, &err);
    } else {
        assets_ok = assets.auto_load(work_dir, &err);
        if (!assets_ok) {
            if (auto res_assets = paths.find_resource("assets"); !res_assets.empty()) {
                assets_ok = assets.load_from_dir(res_assets, &err);
            }
        }
    }

    if (!assets_ok) {
        std::fprintf(stderr, "[llk2-imgui] %s\n%s\n%s\n",
                     i18n.tr("msg.missing_assets.title").c_str(),
                     i18n.tr("msg.missing_assets.body").c_str(),
                     err.c_str());
        return 1;
    }

    llk2::media::AudioEngine audio;
    audio.init(assets, config, &err);

    llk2::ui::imgui::ImGuiApp app(assets, audio, config, i18n, scores, work_dir);
    if (!app.init(smoke_test, &err)) {
        std::fprintf(stderr, "[llk2-imgui] Failed to initialize UI: %s\n", err.c_str());
        audio.shutdown();
        return 1;
    }

    if (smoke_test) {
        // 1. Render initial title frame
        app.render_frame();

        // 2. Start a new game and verify 144-tile board initialization
        app.trigger_new_game();
        auto& gs = app.game_state();
        if (gs.in_title_screen() || !gs.board_active() || gs.board().tiles_left() != 144) {
            std::fprintf(stderr, "[FAIL] llk2-imgui smoke_test: new game failed to initialize board\n");
            app.shutdown();
            audio.shutdown();
            return 2;
        }
        app.render_frame();

        // 3. Test live language switching (zh-TW -> zh-CN -> en -> vi -> zh-TW)
        for (const char* lang : {"zh-CN", "en", "vi", "zh-TW"}) {
            app.set_language(lang);
            app.render_frame();
            if (app.window_title() != i18n.tr("app.title") || i18n.language() != lang) {
                std::fprintf(stderr, "[FAIL] llk2-imgui smoke_test: %s live switch failed\n", lang);
                app.shutdown();
                audio.shutdown();
                return 3;
            }
        }
        if (!forced_lang.empty()) {
            app.set_language(forced_lang);
            app.render_frame();
        }

        // 4. Test live scaling, filter presets, and borderless fullscreen toggle
        app.set_scale_mode(llk2::core::WindowScaleMode::Scale1_5x);
        app.set_scale_filter(llk2::core::ScaleFilter::Bilinear);
        app.render_frame();
        app.set_borderless_fullscreen(true);
        app.render_frame();
        app.set_borderless_fullscreen(false);
        app.set_scale_mode(llk2::core::WindowScaleMode::Scale1x);
        app.set_scale_filter(llk2::core::ScaleFilter::Nearest);
        app.render_frame();

        // 5. Test MIDI track toggle & backend hot-swap
        app.set_midi_track_enabled(101, false);
        app.set_midi_backend(llk2::core::MidiBackend::NativeOS);
        app.set_midi_backend(llk2::core::MidiBackend::EmbeddedSoundFont);
        app.set_midi_track_enabled(101, true);

        // 6. Test matching a pair via hint coordinates
        int c1 = static_cast<int>(std::lround(gs.board().hint_x1()));
        int r1 = static_cast<int>(std::lround(gs.board().hint_y1()));
        int c2 = static_cast<int>(std::lround(gs.board().hint_x2()));
        int r2 = static_cast<int>(std::lround(gs.board().hint_y2()));
        uint64_t t = llk2::ui::common::now_steady_ms();
        gs.on_mouse_down(1, 21.0f + c1 * 40 + 10, 6.0f + r1 * 50 + 10, t);
        gs.on_mouse_down(1, 21.0f + c2 * 40 + 10, 6.0f + r2 * 50 + 10, t + 10);
        app.render_frame();

        // 6b. Regression: draw_hint_overlay() with hint coordinates reset to -1 must not crash
        {
            app.set_hint_highlight(true);
            gs.board().clear_all();
            app.render_frame();
            app.set_hint_highlight(false);
            app.trigger_new_game();
            app.render_frame();
        }

        if (!screenshot_path.empty()) {
            app.set_inspector_visible(true);
            app.render_frame(); // 1st frame computes AutoResize window bounds
            app.render_frame(); // 2nd frame renders visible Inspector + board
            app.save_screenshot(screenshot_path);
        }

        // 7. Test Records / Explain (with localized rules overlay) / Author modals
        app.open_records_modal(-1);
        app.render_frame();
        app.open_explain_modal();
        app.render_frame();
        app.render_frame();
        if (!explain_screenshot_path.empty()) {
            app.save_screenshot(explain_screenshot_path);
        }
        app.open_author_modal();
        app.render_frame();
        app.render_frame();
        if (!about_screenshot_path.empty()) {
            app.save_screenshot(about_screenshot_path);
        }

        // 8. Test Endless Mode modal + launching Endless Mode
        app.open_endless_modal();
        app.render_frame();
        app.render_frame();
        if (!endless_screenshot_path.empty()) {
            app.save_screenshot(endless_screenshot_path);
        }
        llk2::core::EndlessConfig ecfg;
        ecfg.type = llk2::core::EndlessModeType::AllLevels;
        ecfg.shuffle = true;
        ecfg.no_time_limit = true;
        ecfg.unlimited_shuffle = true;
        app.trigger_endless_game(ecfg);
        app.render_frame();
        if (!gs.is_endless() || !gs.no_time_limit() || !gs.unlimited_shuffle()) {
            std::fprintf(stderr, "[FAIL] llk2-imgui smoke_test: endless game failed to start\n");
            app.shutdown();
            audio.shutdown();
            return 4;
        }

        // 8b. Regression: timer expiring while About modal is open must defer game modal cleanly
        {
            llk2::core::EndlessConfig timed_cfg;
            timed_cfg.type = llk2::core::EndlessModeType::AllLevels;
            timed_cfg.no_time_limit = false;
            timed_cfg.unlimited_shuffle = true;
            app.trigger_endless_game(timed_cfg);
            app.open_author_modal();
            app.render_frame();
            gs.tick(llk2::ui::common::now_steady_ms() + 610000);
            app.render_frame();
            if (!gs.awaiting_modal()) {
                std::fprintf(stderr, "[FAIL] llk2-imgui smoke_test: timeout while Author open did not pause game\n");
                app.shutdown();
                audio.shutdown();
                return 5;
            }
        }

        app.trigger_give_up();
        app.render_frame();

        std::printf("[PASS] llk2-imgui smoke test\n");
        app.shutdown();
        audio.shutdown();
        return 0;
    }

    int rc = app.run();
    app.shutdown();
    audio.shutdown();
    return rc;
}

#endif // defined(__EMSCRIPTEN__)
