// Observe button presses outside the pet window only while its follow-focus
// dialog is open. No keyboard, pointer motion, coordinates or event data leave AppKit.
#import <AppKit/AppKit.h>
#include <node_api.h>

static id localMonitor, globalMonitor;
static napi_threadsafe_function notify;

static void stop(void *) {
    if (localMonitor) [NSEvent removeMonitor:localMonitor];
    if (globalMonitor) [NSEvent removeMonitor:globalMonitor];
    localMonitor = globalMonitor = nil;
    if (notify) napi_release_threadsafe_function(notify, napi_tsfn_release);
    notify = nullptr;
}

static void clicked() {
    if (notify) napi_call_threadsafe_function(notify, nullptr, napi_tsfn_nonblocking);
}

static napi_value watch(napi_env env, napi_callback_info info) {
    stop(nullptr);
    napi_value args[2], name;
    size_t count = 2, length = 0;
    void *buffer = nullptr;
    napi_get_cb_info(env, info, &count, args, nullptr, nullptr);
    if (!count) return nullptr;
    if (count != 2 || napi_get_buffer_info(env, args[0], &buffer, &length) != napi_ok ||
        length != sizeof(NSView *)) {
        napi_throw_type_error(env, nullptr, "Expected an Electron window handle and callback");
        return nullptr;
    }
    NSView *view = (__bridge NSView *)*(void **)buffer;
    __weak NSWindow *pet = view.window;
    napi_create_string_utf8(env, "pet-outside-click", NAPI_AUTO_LENGTH, &name);
    if (!pet || napi_create_threadsafe_function(env, args[1], nullptr, name, 1, 1, nullptr, nullptr,
            nullptr, nullptr, &notify) != napi_ok) {
        napi_throw_error(env, nullptr, "Could not watch outside clicks");
        return nullptr;
    }
    napi_unref_threadsafe_function(env, notify);
    NSEventMask mask = NSEventMaskLeftMouseDown | NSEventMaskRightMouseDown | NSEventMaskOtherMouseDown;
    globalMonitor = [NSEvent addGlobalMonitorForEventsMatchingMask:mask handler:^(NSEvent *) {
        clicked();
    }];
    localMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:mask handler:^NSEvent *(NSEvent *event) {
        if (event.window != pet) clicked();
        return event;
    }];
    return nullptr;
}

NAPI_MODULE_INIT() {
    napi_add_env_cleanup_hook(env, stop, nullptr);
    napi_value fn;
    napi_create_function(env, "watch", NAPI_AUTO_LENGTH, watch, nullptr, &fn);
    return fn;
}
