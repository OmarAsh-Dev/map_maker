// Map Maker -> After Effects throwaway test.
// Builds a comp with a few "roads" as shape layers (Trim Paths draw-on animated),
// adds STRESS_LAYERS extra layers to time large exports, saves an .aep next to this
// script, and writes a log file. ExtendScript is ES3: no let/const/JSON/forEach.

var STRESS_LAYERS = 300;

(function () {
  var log = [];
  function note(msg) { log.push(msg); }

  var t0 = new Date().getTime();
  note('AE version: ' + app.version);
  note('Started: ' + new Date().toString());

  var scriptFile = null;
  try { scriptFile = new File($.fileName); } catch (e) { note('$.fileName unavailable: ' + e); }
  var outFolder = (scriptFile && scriptFile.exists) ? scriptFile.parent : Folder.desktop;
  note('Output folder: ' + outFolder.fsName + (scriptFile && scriptFile.exists ? '' : ' (fallback: desktop)'));

  function writeLog() {
    var f = new File(outFolder.fsName + '/ae-spike-log.txt');
    try {
      if (!f.open('w')) throw new Error('open() returned false: ' + f.error);
      f.write(log.join('\r\n'));
      f.close();
      return true;
    } catch (e) {
      return false;
    }
  }

  try {
    note('Open project had ' + app.project.numItems + ' items before newProject()');
    var proj = app.newProject();
    note('newProject() returned ' + (proj ? 'a project' : 'null (user cancelled a save prompt?)'));
    if (!proj) throw new Error('No new project');

    app.beginUndoGroup('Map Maker spike');
    var W = 1920, H = 1080;
    var comp = app.project.items.addComp('Map Maker spike', W, H, 1, 10, 30);
    comp.bgColor = [0.93, 0.92, 0.88];

    function vectorsOf(layer) {
      // Re-fetch every time: adding properties can invalidate older references.
      return layer.property('ADBE Root Vectors Group').property(1).property('ADBE Vectors Group');
    }

    function addRoad(name, points, rgb, width, animate) {
      var layer = comp.layers.addShape();
      layer.name = name;
      layer.property('ADBE Transform Group').property('ADBE Position').setValue([0, 0]);
      var grp = layer.property('ADBE Root Vectors Group').addProperty('ADBE Vector Group');
      grp.name = name;

      vectorsOf(layer).addProperty('ADBE Vector Shape - Group');
      var shape = new Shape();
      shape.vertices = points;
      shape.closed = false;
      vectorsOf(layer).property(1).property('ADBE Vector Shape').setValue(shape);

      vectorsOf(layer).addProperty('ADBE Vector Filter - Trim');
      vectorsOf(layer).addProperty('ADBE Vector Graphic - Stroke');
      var v = vectorsOf(layer);
      var stroke = v.property(3);
      stroke.property('ADBE Vector Stroke Color').setValue(rgb);
      stroke.property('ADBE Vector Stroke Width').setValue(width);
      stroke.property('ADBE Vector Stroke Line Cap').setValue(2);  // round
      stroke.property('ADBE Vector Stroke Line Join').setValue(2); // round

      if (animate) {
        var end = v.property(2).property('ADBE Vector Trim End');
        end.setValueAtTime(0, 0);
        end.setValueAtTime(3, 100);
      }
      return layer;
    }

    // Stress layers first so the hero roads end up on top.
    var t1 = new Date().getTime();
    for (var i = 0; i < STRESS_LAYERS; i++) {
      var x = 100 + Math.random() * (W - 200), y = 100 + Math.random() * (H - 200);
      var pts = [[x, y], [x + 40 + Math.random() * 80, y + Math.random() * 60 - 30], [x + 120 + Math.random() * 80, y + Math.random() * 120 - 60]];
      addRoad('Minor road ' + (i + 1), pts, [0.75, 0.74, 0.7], 2, false);
    }
    note('Built ' + STRESS_LAYERS + ' stress layers in ' + ((new Date().getTime() - t1) / 1000) + ' s');

    addRoad('Nile Corniche', [[80, 900], [400, 760], [760, 700], [1100, 520], [1500, 420], [1840, 180]], [0.95, 0.55, 0.15], 14, true);
    addRoad('Tahrir Street', [[200, 200], [600, 320], [1000, 380], [1400, 600], [1700, 960]], [0.2, 0.45, 0.85], 9, true);
    addRoad('26th of July Corridor', [[60, 540], [500, 560], [960, 540], [1400, 500], [1860, 520]], [0.85, 0.2, 0.35], 11, true);
    note('Built 3 animated hero roads');
    app.endUndoGroup();

    var aep = new File(outFolder.fsName + '/ae-spike.aep');
    var t2 = new Date().getTime();
    var saved = app.project.save(aep);
    note('project.save() returned ' + saved + ' in ' + ((new Date().getTime() - t2) / 1000) + ' s; file exists: ' + aep.exists);
    comp.openInViewer();
  } catch (err) {
    note('ERROR: ' + err.toString() + (err.line ? ' (line ' + err.line + ')' : ''));
  }

  note('Total time: ' + ((new Date().getTime() - t0) / 1000) + ' s');
  var logged = writeLog();
  if (!logged) {
    alert('Map Maker spike finished, but could not write the log file.\n' +
      'Likely cause: Preferences > Scripting & Expressions > "Allow Scripts to Write Files and Access Network" is off.\n\n' +
      log.join('\n'));
  }
})();
