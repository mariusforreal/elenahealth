/* Public home page shown to signed-out visitors. Static content only: it makes no API calls. */
(function () {
  'use strict';
  var E = window.Elena;

  var DEPARTMENTS = ['Emergency', 'Intensive care', 'Surgery', 'Maternity', 'Paediatrics', 'General wards', 'Radiology'];

  function card(title, text) {
    return '<div class="lcard"><h3>' + title + '</h3><p>' + text + '</p></div>';
  }

  E.showLanding = function () {
    document.getElementById('app').innerHTML =
      '<header class="ltop"><div class="brand">ElenaHealth</div><nav aria-label="Page sections">' +
      '<a href="#about">About</a><a href="#departments">Departments</a><a href="#portal">Patient portal</a></nav>' +
      '<button id="gosignin" type="button">Sign in</button></header>' +
      '<main id="view" class="landing">' +
      '<section class="hero"><img src="/assets/img/hero-corridor.jpg" alt="Four healthcare workers in white coats and masks walking down a bright hospital corridor" width="1400" height="933">' +
      '<div class="herotext"><h1>Care that comes together</h1>' +
      '<p>One connected system for beds, records, medications and discharge, so the people caring for you can focus on you.</p>' +
      '<div class="heroactions"><button id="gosignin2" type="button">Sign in to your account</button><a class="btnlink" href="#about">Learn more</a></div></div></section>' +
      '<section id="about" class="lsection"><h2>Built around patients and the teams who care for them</h2><div class="lgrid">' +
      card('For patients', 'Sign in to see your medications and discharge instructions in one place, any time.') +
      card('For clinicians', 'A live bed board, patient records and prescribing, with every access recorded.') +
      card('For operations', 'Track equipment and supplies and get warned before stock runs low.') + '</div></section>' +
      '<section id="portal" class="lsection split"><img src="/assets/img/care-hands.jpg" alt="A nurse holding a patient&#39;s hand beside a hospital bed" loading="lazy" width="1400" height="2100">' +
      '<div><h2>Your care, in your hands</h2><p>The patient portal gives you secure access to your own record. You see your current and past medications and the summary and instructions from each hospital stay.</p>' +
      '<p>Your information is only visible to you and the clinical staff caring for you, and staff access to records is logged.</p>' +
      '<button id="gosignin3" type="button">Open the patient portal</button></div></section>' +
      '<section id="departments" class="lsection"><h2>Departments</h2><div class="chips">' +
      DEPARTMENTS.map(function (d) { return '<span class="chip">' + d + '</span>'; }).join('') + '</div></section>' +
      '<section class="lsection split reverse"><img src="/assets/img/care-room.jpg" alt="A smiling patient seated on a hospital bed as a nurse walks into the room" loading="lazy" width="1400" height="2100">' +
      '<div><h2>Attentive, every day</h2><p>Nurses see which beds are free and which patients are where, updated live, so admissions and transfers happen without phone calls and paperwork.</p></div></section>' +
      '<section class="lsection band"><img src="/assets/img/team.jpg" alt="A team of doctors and nurses standing together in a hospital corridor" loading="lazy" width="1400" height="933">' +
      '<div class="bandtext"><h2>One team, one record</h2><p>Doctors, nurses and administrators work from the same up-to-date information.</p></div></section>' +
      '</main>' +
      '<footer class="lfoot"><p><strong>This is a demonstration system.</strong> ElenaHealth is not a real hospital, and all names and records are fictional. ' +
      'In a real emergency, call your local emergency number.</p>' +
      '<p class="muted">Photographs are free-to-use stock images from Pexels and are used for illustration only. The people shown are not patients or staff of this system.</p></footer>';
    ['gosignin', 'gosignin2', 'gosignin3'].forEach(function (id) {
      document.getElementById(id).addEventListener('click', function () { E.showLogin(); });
    });
  };
})();
