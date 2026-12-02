import queue, sys, threading, unittest
from pathlib import Path
from unittest.mock import Mock, patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'kraken-native-host'))
import host

class HiddenHost(unittest.TestCase):
    def make_app(self):
        with patch.object(host.tk,'Tk') as tk, patch.object(host.threading.Thread,'start'):
            app=host.KrakenHostApp()
        tk.return_value.withdraw.assert_called_once()
        return app

    def test_only_save_dialog_visible(self):
        app=self.make_app(); app.cancel_events['job']=threading.Event()
        q=queue.Queue(); app.save_path_queues['job']=q
        app.ui_queue.put(('ask_save_path','job','test.mp4'))
        with patch.object(host.filedialog,'asksaveasfilename',return_value='/tmp/saved.mp4') as dialog:
            app.poll_queue()
        self.assertEqual(q.get_nowait(),'/tmp/saved.mp4')
        self.assertEqual(dialog.call_args.kwargs['parent'],app.root)
        app.root.deiconify.assert_not_called()
        app.root.attributes.assert_any_call('-topmost',False)

    def test_cancelled_job_does_not_open_dialog(self):
        app=self.make_app(); ev=threading.Event(); ev.set(); app.cancel_events['job']=ev
        q=queue.Queue(); app.save_path_queues['job']=q
        app.ui_queue.put(('ask_save_path','job','test.mp4'))
        with patch.object(host.filedialog,'asksaveasfilename') as dialog:
            app.poll_queue()
        dialog.assert_not_called(); self.assertIsNone(q.get_nowait())

    def test_hidden_progress_does_not_queue_widgets(self):
        app=self.make_app()
        app.update_progress('job',25,100,'Progress'); app.job_finished('job',True,'OK'); app.log_line('Log')
        self.assertTrue(app.ui_queue.empty())

if __name__=='__main__': unittest.main()
