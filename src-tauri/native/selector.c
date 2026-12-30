// Transparent layer-shell selector. Only coordinates go to stdout.
#include <gtk/gtk.h>
#include <gtk-layer-shell.h>
#include <math.h>

typedef struct { double x, y; } Point;
static Point points[1000];
static int count, result = 2;
static gboolean area;
static GtkWidget *active;
static int ox, oy;

static gboolean draw(GtkWidget *w, cairo_t *cr, gpointer unused) {
    cairo_set_operator(cr, CAIRO_OPERATOR_SOURCE);
    cairo_set_source_rgba(cr, 0, 0, 0, 0.012);
    cairo_paint(cr);
    if (active != w || count < 2) return TRUE;
    cairo_set_operator(cr, CAIRO_OPERATOR_OVER);
    if (area) {
        cairo_rectangle(cr, points[0].x, points[0].y,
                        points[1].x - points[0].x, points[1].y - points[0].y);
    } else {
        cairo_move_to(cr, points[0].x, points[0].y);
        for (int i = 1; i < count; ++i) cairo_line_to(cr, points[i].x, points[i].y);
        cairo_close_path(cr);
    }
    cairo_set_source_rgba(cr, 1, .34, .5, .17);
    cairo_fill_preserve(cr);
    cairo_set_source_rgba(cr, 1, .23, .4, .95);
    cairo_set_line_width(cr, 2);
    cairo_set_line_join(cr, CAIRO_LINE_JOIN_ROUND);
    cairo_stroke(cr);
    return TRUE;
}

static gboolean press(GtkWidget *w, GdkEventButton *e, gpointer unused) {
    if (e->button != 1) { gtk_main_quit(); return TRUE; }
    active = w;
    GdkRectangle r;
    gdk_monitor_get_geometry(gtk_layer_get_monitor(GTK_WINDOW(w)), &r);
    ox = r.x; oy = r.y;
    points[0] = (Point){e->x, e->y};
    count = 1;
    return TRUE;
}

static void append(GtkWidget *w, double x, double y, gboolean end) {
    Point p = {CLAMP(x, 0, gtk_widget_get_allocated_width(w)),
               CLAMP(y, 0, gtk_widget_get_allocated_height(w))};
    if (area) { points[1] = p; count = 2; }
    else if (end || (count < 999 && hypot(points[count-1].x-x, points[count-1].y-y) >= 2))
        points[count++] = p;
    gtk_widget_queue_draw(w);
}

static gboolean motion(GtkWidget *w, GdkEventMotion *e, gpointer unused) {
    if (w == active) append(w, e->x, e->y, FALSE);
    return TRUE;
}

static gboolean release(GtkWidget *w, GdkEventButton *e, gpointer unused) {
    if (active != w || e->button != 1) return TRUE;
    append(w, e->x, e->y, TRUE);
    printf("[");
    for (int i = 0; i < count; ++i)
        printf("%s[%d,%d]", i ? "," : "", ox + (int)round(points[i].x), oy + (int)round(points[i].y));
    puts("]");
    result = 0;
    gtk_main_quit();
    return TRUE;
}

static gboolean key(GtkWidget *w, GdkEventKey *e, gpointer unused) {
    if (e->keyval == GDK_KEY_Escape) gtk_main_quit();
    return TRUE;
}

int main(int argc, char **argv) {
    if (argc != 2 || !gtk_init_check(&argc, &argv) || !gtk_layer_is_supported()) return 1;
    GdkDisplay *display = gdk_display_get_default();
    GdkCursor *cursor = gdk_cursor_new_from_name(display, "crosshair");
    GPtrArray *windows = g_ptr_array_new();
    for (int i = 0; i < gdk_display_get_n_monitors(display); ++i) {
        GtkWidget *w = gtk_window_new(GTK_WINDOW_TOPLEVEL);
        GtkWindow *win = GTK_WINDOW(w);
        gtk_layer_init_for_window(win);
        gtk_layer_set_namespace(win, "annotate-selection");
        gtk_layer_set_layer(win, GTK_LAYER_SHELL_LAYER_OVERLAY);
        gtk_layer_set_exclusive_zone(win, -1);
        gtk_layer_set_monitor(win, gdk_display_get_monitor(display, i));
        gtk_layer_set_keyboard_mode(win, GTK_LAYER_SHELL_KEYBOARD_MODE_EXCLUSIVE);
        for (int n = 0; n < 4; ++n) gtk_layer_set_anchor(win, n, TRUE);
        gtk_widget_set_visual(w, gdk_screen_get_rgba_visual(gtk_widget_get_screen(w)));
        gtk_widget_set_app_paintable(w, TRUE);
        gtk_widget_add_events(w, GDK_BUTTON_PRESS_MASK | GDK_BUTTON_RELEASE_MASK | GDK_POINTER_MOTION_MASK);
        g_signal_connect(w, "draw", G_CALLBACK(draw), NULL);
        g_signal_connect(w, "button-press-event", G_CALLBACK(press), NULL);
        g_signal_connect(w, "button-release-event", G_CALLBACK(release), NULL);
        g_signal_connect(w, "motion-notify-event", G_CALLBACK(motion), NULL);
        g_signal_connect(w, "key-press-event", G_CALLBACK(key), NULL);
        g_ptr_array_add(windows, w);
    }
    if (g_str_equal(argv[1], "standby")) {
        int mode = getchar();
        if (mode == EOF) return 2;
        area = mode == 'r';
    } else area = g_str_equal(argv[1], "rectangle");
    if (!windows->len) return 1;
    for (guint i = 0; i < windows->len; ++i) {
        GtkWidget *w = g_ptr_array_index(windows, i);
        gtk_widget_show_all(w);
        gdk_window_set_cursor(gtk_widget_get_window(w), cursor);
    }
    gtk_main();
    return result;
}
