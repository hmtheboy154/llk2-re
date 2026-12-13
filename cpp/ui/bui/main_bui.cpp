#include "core/app_paths.hpp"
#include "core/config.hpp"
#include "core/hst_score.hpp"
#include "core/i18n.hpp"
#include "media/asset_manager.hpp"
#include "media/audio_engine.hpp"
#include "ui/bui/bui_app.hpp"
#include "ui/common/ui_helpers.hpp"

#include <cmath>
#include <cstdio>
#include <filesystem>
#include <string>

int main(int argc, char* argv[]) {
    std::filesystem::path custom_data_dir;
    std::filesystem::path custom_assets_dir;
    std::filesystem::path screenshot_path;
    std::filesystem::path inspector_screenshot_path;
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
        } else if (arg == "--inspector-screenshot" && i + 1 < argc) {
            inspector_screenshot_path = argv[++i];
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
        std::fprintf(stderr, "[llk2-bui] %s\n%s\n%s\n",
                     i18n.tr("msg.missing_assets.title").c_str(),
                     i18n.tr("msg.missing_assets.body").c_str(),
                     err.c_str());
        return 1;
    }

    llk2::media::AudioEngine audio;
    audio.init(assets, config, &err);

    llk2::ui::bui::BuiApp app(assets, audio, config, i18n, scores, work_dir);
    if (!app.init(smoke_test, &err)) {
        std::fprintf(stderr, "[llk2-bui] Failed to initialize UI: %s\n", err.c_str());
        audio.shutdown();
        return 1;
    }

    if (smoke_test) {
        // 1. Render title screen into offscreen BuiRaster (works with zero display server!)
        if (!app.render_headless_frame()) {
            std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: title frame render failed\n");
            app.shutdown();
            audio.shutdown();
            return 2;
        }

        // 2. Start a new game and verify 144-tile board initialization
        app.trigger_new_game();
        auto& gs = app.game_state();
        if (gs.in_title_screen() || !gs.board_active() || gs.board().tiles_left() != 144) {
            std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: new game failed to initialize board\n");
            app.shutdown();
            audio.shutdown();
            return 3;
        }
        app.render_headless_frame();

        // 3. Test live language switching via the actual Language menu callback path
        //    (regression test for menu_langs_ dangling-reference std::bad_alloc & tick state!)
        for (size_t idx : {size_t(1), size_t(2), size_t(3), size_t(0)}) {
            app.simulate_language_menu_pick(idx);
            app.render_headless_frame();
            if (app.current_title() != i18n.tr("app.title") || config.language != i18n.language()) {
                std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: menu language pick %zu failed\n", idx);
                app.shutdown();
                audio.shutdown();
                return 4;
            }
        }
        if (!forced_lang.empty()) {
            app.set_language(forced_lang);
            app.render_headless_frame();
        }

        // 4. Test Blender Dark/Light theme switching + CJK font preservation
        app.set_blender_theme("light");
        if (app.current_theme() != "light") {
            std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: Blender light theme switch failed\n");
            app.shutdown();
            audio.shutdown();
            return 5;
        }
        app.render_headless_frame();
        app.set_blender_theme("dark");
        app.render_headless_frame();

        // 5. Test scaling, filter presets, and borderless fullscreen toggle
        app.set_scale_mode(llk2::core::WindowScaleMode::Scale1_5x);
        app.set_scale_filter(llk2::core::ScaleFilter::Bilinear);
        app.render_headless_frame();
        app.set_borderless_fullscreen(true);
        app.render_headless_frame();
        app.set_borderless_fullscreen(false);
        app.set_scale_mode(llk2::core::WindowScaleMode::Scale1x);
        app.set_scale_filter(llk2::core::ScaleFilter::Nearest);
        app.render_headless_frame();

        // 6. Test MIDI track toggle & backend hot-swap
        app.set_midi_track_enabled(101, false);
        app.set_midi_backend(llk2::core::MidiBackend::NativeOS);
        app.set_midi_backend(llk2::core::MidiBackend::EmbeddedSoundFont);
        app.set_midi_track_enabled(101, true);

        // 7. Test F12 Inspector + Board Hint Pair highlight
        app.set_inspector_visible(true);
        app.set_hint_highlight(true);
        app.render_headless_frame();
        if (!app.render_inspector_headless_frame(inspector_screenshot_path)) {
            std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: inspector headless render failed\n");
            app.shutdown();
            audio.shutdown();
            return 6;
        }

        // 8. Test matching a pair via hint coordinates
        int c1 = static_cast<int>(std::lround(gs.board().hint_x1()));
        int r1 = static_cast<int>(std::lround(gs.board().hint_y1()));
        int c2 = static_cast<int>(std::lround(gs.board().hint_x2()));
        int r2 = static_cast<int>(std::lround(gs.board().hint_y2()));
        uint64_t t = llk2::ui::common::now_steady_ms();
        gs.on_mouse_down(1, 21.0f + c1 * 40 + 10, 6.0f + r1 * 50 + 10, t);
        gs.on_mouse_down(1, 21.0f + c2 * 40 + 10, 6.0f + r2 * 50 + 10, t + 10);
        app.render_headless_frame();

        // 8b. Regression test: left-clicking or right-clicking a board tile must NOT trap
        // BUI custom-widget keyboard focus (keyboard cursor/selection/cancel must work right away!)
        app.render_headless_frame();
        // Pick a guaranteed occupied tile unaffected by step 8's pending link flash
        int click_c = 1, click_r = 1;
        for (int r = 1; r <= llk2::core::Board::kPlayRows; ++r) {
            bool found = false;
            for (int c = 1; c <= llk2::core::Board::kPlayCols; ++c) {
                if ((c == c1 && r == r1) || (c == c2 && r == r2)) continue;
                if (gs.board().cell(c, r).occupied) {
                    click_c = c;
                    click_r = r;
                    found = true;
                    break;
                }
            }
            if (found) break;
        }
        const int click_x = llk2::core::GameState::kOffX + click_c * 40 + 20;
        const int click_y = 28 + llk2::core::GameState::kOffY + click_r * 50 + 25;
        app.simulate_click(click_x, click_y);
        if (gs.sel1_c() != click_c || gs.sel1_r() != click_r) {
            std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: simulated board tile click did not select tile\n");
            app.shutdown();
            audio.shutdown();
            return 6;
        }
        app.simulate_key("Right");
        if (!gs.cursor_active()) {
            std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: keyboard Right blocked after mouse click on board\n");
            app.shutdown();
            audio.shutdown();
            return 6;
        }
        app.simulate_key("BackSpace");
        if (gs.sel1_c() >= 0) {
            std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: keyboard BackSpace blocked after mouse click on board\n");
            app.shutdown();
            audio.shutdown();
            return 6;
        }
        // Right-clicking on board to undo must also keep keyboard active
        app.simulate_click(click_x, click_y);
        app.simulate_right_click(click_x, click_y);
        app.simulate_key("ISO_Left_Tab", BK_SHIFT);
        if (!gs.cursor_active()) {
            std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: keyboard Shift+Tab blocked after right-click on board\n");
            app.shutdown();
            audio.shutdown();
            return 6;
        }

        // 9. Regression test: open Explain & Author modals and simulate clicking directly on
        // the image/modal (must NOT segfault and must close cleanly via deferred frame action!)
        app.open_explain_modal();
        app.render_headless_frame(screenshot_path);
        app.simulate_click(384, 300); // center of Explain image
        app.render_headless_frame();
        if (app.is_modal_open()) {
            std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: Explain modal did not close on click\n");
            app.shutdown();
            audio.shutdown();
            return 7;
        }

        app.open_author_modal();
        app.render_headless_frame(about_screenshot_path);
        // Click inside the About card (non-link left side) must NOT crash or close accidentally
        app.simulate_click(180, 260);
        app.render_headless_frame();
        if (!app.is_modal_open()) {
            std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: Author modal unexpectedly closed on image click\n");
            app.shutdown();
            audio.shutdown();
            return 8;
        }
        // Click on the dim backdrop below the modal dialog must close cleanly
        app.simulate_click(384, 540);
        app.render_headless_frame();
        if (app.is_modal_open()) {
            std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: Author modal did not close on backdrop click\n");
            app.shutdown();
            audio.shutdown();
            return 8;
        }

        app.open_records_modal(-1);
        app.render_headless_frame();
        app.close_active_modal();

        // 10. Test Endless Mode modal + launching Endless Mode
        app.open_endless_modal();
        app.render_headless_frame(endless_screenshot_path);
        app.close_active_modal();
        llk2::core::EndlessConfig ecfg;
        ecfg.type = llk2::core::EndlessModeType::AllLevels;
        ecfg.shuffle = true;
        ecfg.no_time_limit = true;
        ecfg.unlimited_shuffle = true;
        app.trigger_endless_game(ecfg);
        app.render_headless_frame();
        if (!gs.is_endless() || !gs.no_time_limit() || !gs.unlimited_shuffle()) {
            std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: endless game failed to start\n");
            app.shutdown();
            audio.shutdown();
            return 9;
        }

        // 10b. Regression: timer expiring while About/Rules/Records modal is open must display
        // the queued TimeoutGameOverModal as soon as that modal closes (never freeze awaiting_modal!).
        {
            llk2::core::EndlessConfig timed_cfg;
            timed_cfg.type = llk2::core::EndlessModeType::AllLevels;
            timed_cfg.no_time_limit = false;
            timed_cfg.unlimited_shuffle = true;
            app.trigger_endless_game(timed_cfg);
            app.open_author_modal();
            app.render_headless_frame();
            gs.tick(llk2::ui::common::now_steady_ms() + 610000);
            app.render_headless_frame();
            if (!gs.awaiting_modal() || !app.is_modal_open()) {
                std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: timeout while Author open did not queue modal\n");
                app.shutdown();
                audio.shutdown();
                return 10;
            }
            app.close_active_modal();
            app.render_headless_frame();
            if (!app.is_modal_open()) {
                std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: closing Author lost queued TimeoutGameOverModal\n");
                app.shutdown();
                audio.shutdown();
                return 10;
            }
            app.simulate_key("Return");
            app.render_headless_frame();
            if (gs.awaiting_modal() || app.is_modal_open() || !gs.in_title_screen()) {
                std::fprintf(stderr, "[FAIL] llk2-bui smoke_test: queued TimeoutGameOverModal did not dismiss cleanly\n");
                app.shutdown();
                audio.shutdown();
                return 10;
            }
        }

        app.set_hint_highlight(false);
        app.set_inspector_visible(false);

        app.trigger_give_up();
        app.render_headless_frame();

        std::printf("[PASS] llk2-bui smoke test\n");
        app.shutdown();
        audio.shutdown();
        return 0;
    }

    int rc = app.run();
    app.shutdown();
    audio.shutdown();
    return rc;
}
