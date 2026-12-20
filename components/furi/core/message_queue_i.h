#pragma once

#include "message_queue.h"
#include "thread.h"

/** The thread that must not wait forever in furi_message_queue_put().
 *
 * The GUI thread runs the input callbacks of apps while it holds the GUI lock.
 * Most of them put the event into a small queue of the app and wait until there
 * is room. An app that is closing does not read that queue any more but waits
 * for the GUI lock: the whole device froze. */
void furi_message_queue_set_gui_thread(FuriThreadId thread_id);
